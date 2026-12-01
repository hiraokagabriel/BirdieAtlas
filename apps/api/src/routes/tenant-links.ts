import type { FastifyInstance, FastifyRequest } from 'fastify'
import { db } from '../db/index.js'
import { tenantLinks, tenants } from '../db/schema.js'
import { publicTenantColumns } from '../db/public-columns.js'
import { and, asc, count, desc, eq, inArray, or, sql } from 'drizzle-orm'
import { z } from 'zod'
import { randomUUID } from 'crypto'
import { createTenantLinkSchema, paginationQuerySchema } from '@birdie-atlas/validators'
import { paginate } from '../domain/pagination.js'
import { wouldCreateCycle } from '../domain/tenant-links.js'
import { recalculateTenantRankings } from '../services/ranking-engine.js'
import { requestTenantId } from '../middleware/tenant-scope.js'

// Vínculos entre perfis (Fase C; ver especificação, Tenant). O perfil da requisição (X-Tenant) é o pai no POST e
// um dos dois donos nas demais rotas. Sem checagem de admin aqui: o guard global cuida disso.

const linkParamsSchema = z.object({ linkId: z.string().trim().min(1) })
const ACTIVE_STATUSES = ['pending', 'accepted'] as const

type LinkOutcome = { status: 200 | 201; body: unknown } | { status: 404 | 409; body: { error: string; code: string; details?: unknown } }

/** Trava por transação: criar e aceitar vínculos são serializados, para o ciclo não passar em duas requisições ao mesmo tempo. */
async function lockTenantLinks(tx: Parameters<Parameters<typeof db.transaction>[0]>[0]): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext('tenant_links'))`)
}

export async function tenantLinksRoutes(app: FastifyInstance) {
  app.get('/tenant-links', async (request) => {
    const query = paginationQuerySchema.parse(request.query)
    const tenantId = requestTenantId(request)
    const where = and(
      inArray(tenantLinks.status, [...ACTIVE_STATUSES]),
      or(eq(tenantLinks.parentTenantId, tenantId), eq(tenantLinks.childTenantId, tenantId)),
    )

    return paginate(
      query,
      async (limit, offset) => {
        const links = await db
          .select({
            id: tenantLinks.id,
            status: tenantLinks.status,
            createdAt: tenantLinks.createdAt,
            acceptedAt: tenantLinks.acceptedAt,
            parentTenantId: tenantLinks.parentTenantId,
            childTenantId: tenantLinks.childTenantId,
          })
          .from(tenantLinks)
          .where(where)
          .orderBy(desc(tenantLinks.createdAt), asc(tenantLinks.id))
          .limit(limit)
          .offset(offset)
        const profileIds = [...new Set(links.flatMap((link) => [link.parentTenantId, link.childTenantId]))]
        const profiles = profileIds.length
          ? await db.select(publicTenantColumns).from(tenants).where(inArray(tenants.id, profileIds))
          : []
        const byId = new Map(profiles.map((profile) => [profile.id, profile]))
        return links.map(({ parentTenantId, childTenantId, ...link }) => ({
          ...link,
          parent: byId.get(parentTenantId) ?? null,
          child: byId.get(childTenantId) ?? null,
        }))
      },
      async () => (await db.select({ total: count() }).from(tenantLinks).where(where))[0]?.total ?? 0,
    )
  })

  app.post('/tenant-links', async (request, reply) => {
    const { childTenantId } = createTenantLinkSchema.parse(request.body)
    const tenantId = requestTenantId(request)

    const outcome = await db.transaction(async (tx): Promise<LinkOutcome> => {
      await lockTenantLinks(tx)
      const [child] = await tx.select({ id: tenants.id }).from(tenants).where(eq(tenants.id, childTenantId))
      if (!child) return { status: 404, body: { error: 'Perfil não encontrado.', code: 'TENANT_NOT_FOUND' } }

      const active = await tx
        .select({ id: tenantLinks.id, parentTenantId: tenantLinks.parentTenantId, childTenantId: tenantLinks.childTenantId })
        .from(tenantLinks)
        .where(inArray(tenantLinks.status, [...ACTIVE_STATUSES]))
      const existing = active.find((link) => link.parentTenantId === tenantId && link.childTenantId === childTenantId)
      if (existing) {
        return { status: 409, body: { error: 'Já existe um vínculo entre estes perfis.', code: 'TENANT_LINK_EXISTS', details: { linkId: existing.id } } }
      }
      if (wouldCreateCycle(active, tenantId, childTenantId)) {
        return { status: 409, body: { error: 'Este vínculo fecharia um ciclo entre perfis.', code: 'TENANT_LINK_CYCLE' } }
      }

      const [link] = await tx
        .insert(tenantLinks)
        .values({ id: randomUUID(), parentTenantId: tenantId, childTenantId, status: 'pending' })
        .returning()
      return { status: 201, body: link }
    })

    return reply.status(outcome.status).send(outcome.body)
  })

  app.post('/tenant-links/:linkId/accept', async (request, reply) => {
    const { linkId } = linkParamsSchema.parse(request.params)
    const tenantId = requestTenantId(request)

    const outcome = await db.transaction(async (tx): Promise<LinkOutcome> => {
      await lockTenantLinks(tx)
      const [pending] = await tx
        .select()
        .from(tenantLinks)
        .where(and(eq(tenantLinks.id, linkId), eq(tenantLinks.childTenantId, tenantId), eq(tenantLinks.status, 'pending')))
      if (!pending) return { status: 404, body: { error: 'Vínculo não encontrado.', code: 'TENANT_LINK_NOT_FOUND' } }

      const active = await tx
        .select({ id: tenantLinks.id, parentTenantId: tenantLinks.parentTenantId, childTenantId: tenantLinks.childTenantId })
        .from(tenantLinks)
        .where(inArray(tenantLinks.status, [...ACTIVE_STATUSES]))
      const others = active.filter((link) => link.id !== pending.id)
      if (wouldCreateCycle(others, pending.parentTenantId, pending.childTenantId)) {
        return { status: 409, body: { error: 'Este vínculo fecharia um ciclo entre perfis.', code: 'TENANT_LINK_CYCLE' } }
      }

      const [accepted] = await tx
        .update(tenantLinks)
        .set({ status: 'accepted', acceptedAt: new Date(), updatedAt: new Date() })
        .where(and(eq(tenantLinks.id, linkId), eq(tenantLinks.childTenantId, tenantId), eq(tenantLinks.status, 'pending')))
        .returning()
      if (!accepted) return { status: 404, body: { error: 'Vínculo não encontrado.', code: 'TENANT_LINK_NOT_FOUND' } }
      return { status: 200, body: accepted }
    })

    if (outcome.status === 200) {
      // O pai de um vínculo não muda: lido depois da transação para não alterar o retorno do accept.
      const [link] = await db.select({ parentTenantId: tenantLinks.parentTenantId }).from(tenantLinks).where(eq(tenantLinks.id, linkId))
      if (link) refreshTenantRankings(request, link.parentTenantId)
    }

    return reply.status(outcome.status).send(outcome.body)
  })

  app.delete('/tenant-links/:linkId', async (request, reply) => {
    const { linkId } = linkParamsSchema.parse(request.params)
    const tenantId = requestTenantId(request)

    const where = and(
      eq(tenantLinks.id, linkId),
      inArray(tenantLinks.status, [...ACTIVE_STATUSES]),
      or(eq(tenantLinks.parentTenantId, tenantId), eq(tenantLinks.childTenantId, tenantId)),
    )
    // Lê o status anterior na mesma transação: o RETURNING só devolve o valor novo ('revoked').
    const revoked = await db.transaction(async (tx) => {
      const [current] = await tx
        .select({ status: tenantLinks.status, parentTenantId: tenantLinks.parentTenantId })
        .from(tenantLinks).where(where).for('update')
      if (!current) return null
      await tx.update(tenantLinks).set({ status: 'revoked', revokedAt: new Date(), updatedAt: new Date() }).where(where)
      return current
    })
    if (!revoked) return reply.status(404).send({ error: 'Vínculo não encontrado.', code: 'TENANT_LINK_NOT_FOUND' })
    if (revoked.status === 'accepted') refreshTenantRankings(request, revoked.parentTenantId)
    return reply.status(204).send()
  })
}

/** Recalcula os rankings do perfil pai depois de aceitar ou revogar um vínculo; falha só vai ao log. */
// Fora da requisição: aceitar ou revogar não espera o recálculo (falha só vai ao log).
function refreshTenantRankings(request: FastifyRequest, tenantId: string): void {
  recalculateTenantRankings(tenantId).catch((err: unknown) => {
    request.log.error({ err }, 'falha ao recalcular os rankings do perfil pai')
  })
}
