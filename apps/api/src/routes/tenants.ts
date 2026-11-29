import type { FastifyInstance } from 'fastify'
import { db } from '../db/index.js'
import { tenants } from '../db/schema.js'
import { publicTenantColumns } from '../db/public-columns.js'
import { eq, asc, count } from 'drizzle-orm'
import { z } from 'zod'
import { randomUUID } from 'crypto'
import { createTenantSchema, paginationQuerySchema, tenantPinSchema, tenantSlugSchema, updateTenantSchema } from '@birdie-atlas/validators'
import { paginate } from '../domain/pagination.js'
import { hashPin } from '../domain/pin-hash.js'

// Rotas de perfil são globais (sem X-Tenant). Escrita exige o PIN mestre (MASTER_ONLY no guard).
// O hash do PIN nunca sai: as respostas usam publicTenantColumns.
const pinBodySchema = z.object({ pin: tenantPinSchema })
const tenantIdParams = z.object({ id: z.string().trim().min(1) })

export async function tenantsRoutes(app: FastifyInstance) {
  app.get('/tenants', async (request) => {
    const query = paginationQuerySchema.parse(request.query)
    return paginate(
      query,
      (limit, offset) => db.select(publicTenantColumns).from(tenants).orderBy(asc(tenants.name), asc(tenants.id)).limit(limit).offset(offset),
      async () => (await db.select({ total: count() }).from(tenants))[0]?.total ?? 0,
    )
  })

  app.get('/tenants/by-slug/:slug', async (request, reply) => {
    const { slug } = z.object({ slug: tenantSlugSchema }).parse(request.params)
    const [tenant] = await db.select(publicTenantColumns).from(tenants).where(eq(tenants.slug, slug))
    if (!tenant) return reply.status(404).send({ error: 'Perfil não encontrado.', code: 'TENANT_NOT_FOUND' })
    return tenant
  })

  app.get('/tenants/:id', async (request, reply) => {
    const { id } = tenantIdParams.parse(request.params)
    const [tenant] = await db.select(publicTenantColumns).from(tenants).where(eq(tenants.id, id))
    if (!tenant) return reply.status(404).send({ error: 'Perfil não encontrado.', code: 'TENANT_NOT_FOUND' })
    return tenant
  })

  app.post('/tenants', async (request, reply) => {
    const { pin, ...data } = createTenantSchema.parse(request.body)
    const [taken] = await db.select({ id: tenants.id }).from(tenants).where(eq(tenants.slug, data.slug))
    if (taken) return reply.status(409).send({ error: 'Já existe um perfil com este endereço.', code: 'SLUG_TAKEN' })

    const [tenant] = await db
      .insert(tenants)
      .values({ id: randomUUID(), ...data, adminPinHash: await hashPin(pin) })
      .returning(publicTenantColumns)
    return reply.status(201).send(tenant)
  })

  // `strict`: slug é imutável e o PIN tem rota própria, então o zod recusa os dois aqui.
  app.put('/tenants/:id', async (request, reply) => {
    const { id } = tenantIdParams.parse(request.params)
    const body = updateTenantSchema.parse(request.body)
    const [tenant] = await db
      .update(tenants)
      .set({ ...body, updatedAt: new Date() })
      .where(eq(tenants.id, id))
      .returning(publicTenantColumns)
    if (!tenant) return reply.status(404).send({ error: 'Perfil não encontrado.', code: 'TENANT_NOT_FOUND' })
    return tenant
  })

  // Trocar o PIN derruba as sessões do perfil: o token assinado cobre a impressão do hash atual.
  app.put('/tenants/:id/pin', async (request, reply) => {
    const { id } = tenantIdParams.parse(request.params)
    const { pin } = pinBodySchema.parse(request.body)
    const [tenant] = await db
      .update(tenants)
      .set({ adminPinHash: await hashPin(pin), updatedAt: new Date() })
      .where(eq(tenants.id, id))
      .returning({ id: tenants.id })
    if (!tenant) return reply.status(404).send({ error: 'Perfil não encontrado.', code: 'TENANT_NOT_FOUND' })
    return reply.status(204).send()
  })
}
