import type { FastifyInstance, FastifyReply } from 'fastify'
import { and, asc, eq, inArray, isNull, ne, or, sql } from 'drizzle-orm'
import { z } from 'zod'
import { db } from '../db/index.js'
import { athletes, pairs, rankingEntries, tournamentCategories, tournamentRegistrations, tournaments } from '../db/schema.js'
import { MIN_BIRTH_YEAR } from '../domain/birth-year.js'
import { GUEST_NAME_MAX, matchGuest, planDuplicateMerges, type GuestCandidate } from '../domain/guest-list.js'
import { fold } from '../domain/tournament-import.js'
import { checkGuestMerge, planPairMerge, sharedCategories, type MergeRefusal } from '../domain/guest-merge.js'
import { requestTenantId } from '../middleware/tenant-scope.js'
import { assertInTenant } from '../services/tenant-scope.js'

// Juntar um avulso a um atleta cadastrado ou a outro avulso, e editar o avulso (admin; a escrita passa pelo guard global).
// Ver ESPECIFICACAO_COMPLETA.md, "Avulsos".

const params = z.object({ id: z.string().min(1) })
const body = z.object({ targetAthleteId: z.string().min(1) })
const editBody = z.object({
  name: z.string().trim().min(1).max(GUEST_NAME_MAX).optional(),
  birthYear: z.number().int().min(MIN_BIRTH_YEAR).nullable().optional(),
  gender: z.enum(['M', 'F']).optional(),
  /** Confirmação da mescla: aplica a edição e junta o avulso a este atleta (o que `NAME_CONFLICT` apontou). */
  mergeIntoId: z.string().min(1).optional(),
})

export class MergeError extends Error {
  constructor(readonly status: number, readonly code: string, message: string, readonly details?: unknown) {
    super(message)
  }
}

const refuse = (r: MergeRefusal) => new MergeError(r.status, r.code, r.error)

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0]

/** Mesmo lock da lista colada e da planilha amistosa: ninguém reaproveita o avulso enquanto ele some. */
export const lockGuests = (tx: Tx) => tx.execute(sql`select pg_advisory_xact_lock(hashtext('athletes:guest'))`)

/** Junta o avulso `id` ao atleta `targetAthleteId` (cadastrado ou outro avulso). Chamar já sob `lockGuests`. */
export async function mergeInTx(tx: Tx, id: string, targetAthleteId: string) {
  const found = await tx.select({ id: athletes.id, guest: athletes.guest, gender: athletes.gender, birthYear: athletes.birthYear, name: athletes.name, guestTenantId: athletes.guestTenantId })
    .from(athletes).where(and(inArray(athletes.id, [id, targetAthleteId]), isNull(athletes.deletedAt))).for('update')
  const source = found.find((a) => a.id === id)
  const target = found.find((a) => a.id === targetAthleteId)
  if (!source) throw new MergeError(404, 'ATHLETE_NOT_FOUND', 'Jogador avulso não encontrado.')
  if (!target) throw new MergeError(404, 'TARGET_NOT_FOUND', 'Atleta de destino não encontrado.')
  const refusal = checkGuestMerge(source, target)
  if (refusal) throw refuse(refusal)

  // Inclui as duplas excluídas do avulso: o histórico delas também passa para o atleta. Trava as linhas lidas.
  const pairRows = (await tx.select({ id: pairs.id, athlete1Id: pairs.athlete1Id, athlete2Id: pairs.athlete2Id, discipline: pairs.discipline, deletedAt: pairs.deletedAt, active: pairs.active })
    .from(pairs)
    .where(and(or(eq(pairs.athlete1Id, id), eq(pairs.athlete2Id, id), eq(pairs.athlete1Id, targetAthleteId), eq(pairs.athlete2Id, targetAthleteId))))
    .for('update'))
    .map((p) => ({ ...p, deleted: p.deletedAt !== null }))
  const plan = planPairMerge(pairRows, id, targetAthleteId)
  if (plan.conflict) throw new MergeError(409, 'MERGE_CONFLICT', 'O avulso tem dupla com o próprio atleta: exclua essa dupla antes de juntar.')

  // Inscrições ativas (não recusadas) de cada um, simples e duplas: depois da junção o atleta não pode
  // aparecer duas vezes na mesma categoria.
  const pairsOf = (athleteId: string) => pairRows.filter((p) => !p.deleted &&  p.athlete1Id === athleteId || p.athlete2Id === athleteId).map((p) => p.id)
  const activeCategories = async (athleteId: string) => {
    const pairIds = pairsOf(athleteId)
    const rows = await tx.select({ categoryId: tournamentRegistrations.categoryId }).from(tournamentRegistrations)
      .where(and(isNull(tournamentRegistrations.deletedAt), ne(tournamentRegistrations.status, 'rejected'),
        pairIds.length ? or(eq(tournamentRegistrations.athleteId, athleteId), inArray(tournamentRegistrations.pairId, pairIds)) : eq(tournamentRegistrations.athleteId, athleteId)))
    return rows.map((r) => r.categoryId)
  }
  const shared = sharedCategories(await activeCategories(id), await activeCategories(targetAthleteId))
  if (shared.length) {
    const names = await tx.select({ name: tournamentCategories.name }).from(tournamentCategories).where(inArray(tournamentCategories.id, shared))
    throw new MergeError(409, 'MERGE_CONFLICT', 'Os dois já estão inscritos na mesma categoria. Remova uma das inscrições antes de juntar.',
      { categories: names.map((n) => n.name) })
  }

  // Os dois no mesmo ranking: juntar duplicaria a linha do atleta.
  const rankingRows = await tx.select({ rankingId: rankingEntries.rankingId, athleteId: rankingEntries.athleteId, athlete2Id: rankingEntries.athlete2Id })
    .from(rankingEntries).where(or(inArray(rankingEntries.athleteId, [id, targetAthleteId]), inArray(rankingEntries.athlete2Id, [id, targetAthleteId])))
  const rankingsOf = (a: string) => rankingRows.filter((r) => r.athleteId === a || r.athlete2Id === a).map((r) => r.rankingId)
  if (sharedCategories(rankingsOf(id), rankingsOf(targetAthleteId)).length) {
    throw new MergeError(409, 'MERGE_CONFLICT', 'Os dois já aparecem no mesmo ranking. Recalcule ou ajuste o ranking antes de juntar.')
  }

  const now = new Date()
  const singles = await tx.update(tournamentRegistrations).set({ athleteId: targetAthleteId, updatedAt: now })
    .where(eq(tournamentRegistrations.athleteId, id)).returning({ id: tournamentRegistrations.id })
  for (const step of plan.steps) {
    if (step.action === 'update') {
      await tx.update(pairs).set({ [step.column]: targetAthleteId, updatedAt: now }).where(eq(pairs.id, step.pairId))
    } else {
      await tx.update(tournamentRegistrations).set({ pairId: step.intoPairId, updatedAt: now }).where(eq(tournamentRegistrations.pairId, step.pairId))
      await tx.update(pairs).set({ deletedAt: now, active: false, updatedAt: now }).where(eq(pairs.id, step.pairId))
    }
  }
  await tx.update(rankingEntries).set({ athleteId: targetAthleteId }).where(eq(rankingEntries.athleteId, id))
  await tx.update(rankingEntries).set({ athlete2Id: targetAthleteId }).where(eq(rankingEntries.athlete2Id, id))
  if (target.birthYear === null && source.birthYear !== null) {
    await tx.update(athletes).set({ birthYear: source.birthYear, updatedAt: now }).where(eq(athletes.id, targetAthleteId))
  }
  await tx.update(athletes).set({ deletedAt: now, active: false, updatedAt: now }).where(eq(athletes.id, id))

  return { target: { id: target.id, name: target.name }, registrationsMoved: singles.length, pairsUpdated: plan.steps.length }
}

/** Erros da junção como resposta; qualquer outro é relançado. */
export function sendMergeError(err: unknown, reply: FastifyReply) {
  // Inscrição ou dupla criada ao mesmo tempo por outra tela: o índice único recusa; vira conflito, não 500.
  if ((err as { code?: string }).code === '23505') {
    return reply.status(409).send({ error: 'Outra alteração mexeu nas inscrições ao mesmo tempo. Tente de novo.', code: 'MERGE_CONFLICT' })
  }
  if (err instanceof MergeError) {
    return reply.status(err.status).send({ error: err.message, code: err.code, ...(err.details ? { details: err.details } : {}) })
  }
  throw err
}

const duplicatesBody = z.object({ dryRun: z.boolean().default(true) })

type DuplicatePair = { guest: GuestCandidate & { guest: boolean }; target: GuestCandidate & { guest: boolean } }

/** Avulsos da federação que são a mesma pessoa de um cadastrado ou de um avulso mais antigo (ver `planDuplicateMerges`). */
async function loadDuplicatePlan(tenantId: string) {
  const cols = { id: athletes.id, name: athletes.name, gender: athletes.gender, birthYear: athletes.birthYear }
  const [guests, registered] = await Promise.all([
    db.select(cols).from(athletes)
      .where(and(eq(athletes.guest, true), eq(athletes.guestTenantId, tenantId), isNull(athletes.deletedAt)))
      .orderBy(asc(athletes.createdAt), asc(athletes.id)),
    db.select(cols).from(athletes)
      .where(and(eq(athletes.guest, false), eq(athletes.tenantId, tenantId), eq(athletes.active, true), isNull(athletes.deletedAt)))
      .orderBy(asc(athletes.createdAt), asc(athletes.id)),
  ])
  const byId = new Map<string, GuestCandidate & { guest: boolean }>([
    ...guests.map((g) => [g.id, { ...g, guest: true }] as const),
    ...registered.map((r) => [r.id, { ...r, guest: false }] as const),
  ])
  const plan: DuplicatePair[] = planDuplicateMerges(registered, guests).map((p) => ({ guest: byId.get(p.guestId)!, target: byId.get(p.targetId)! }))
  const view = plan.map((p) => ({ guestId: p.guest.id, name: p.guest.name, targetId: p.target.id, targetName: p.target.name, targetGuest: p.target.guest }))
  return { plan, view }
}

/** Junta cada par numa transação própria; o que conflita (mesma categoria, ranking...) é pulado com o motivo. */
async function applyDuplicatePlan(plan: readonly DuplicatePair[]) {
  const redirect = new Map<string, string>()
  const skipped: { guestId: string; name: string; code: string; error: string }[] = []
  let merged = 0
  for (const p of plan) {
    const targetId = redirect.get(p.target.id) ?? p.target.id
    try {
      await db.transaction(async (tx) => {
        await lockGuests(tx)
        await mergeInTx(tx, p.guest.id, targetId)
      })
      redirect.set(p.guest.id, targetId)
      merged++
    } catch (err) {
      if (err instanceof MergeError) skipped.push({ guestId: p.guest.id, name: p.guest.name, code: err.code, error: err.message })
      else if ((err as { code?: string }).code === '23505') skipped.push({ guestId: p.guest.id, name: p.guest.name, code: 'MERGE_CONFLICT', error: 'Outra alteração mexeu nas inscrições ao mesmo tempo.' })
      else throw err
    }
  }
  return { merged, skipped }
}

/**
 * Depois de inscrever ou substituir atletas: junta, sozinho, quem tem o mesmo nome e gênero de outro atleta (avulso e
 * cadastrado, ou dois avulsos), para o jogador ter um perfil só. Só mexe nos pares que envolvem `athleteIds`; conflito
 * é pulado e nunca derruba a inscrição.
 */
export async function autoMergeTwins(athleteIds: readonly string[], tenantId: string): Promise<{ merged: number }> {
  if (athleteIds.length === 0) return { merged: 0 }
  try {
    const touched = new Set(athleteIds)
    const { plan } = await loadDuplicatePlan(tenantId)
    const { merged } = await applyDuplicatePlan(plan.filter((p) => touched.has(p.guest.id) || touched.has(p.target.id)))
    return { merged }
  } catch {
    return { merged: 0 }
  }
}

export async function guestMergeRoutes(app: FastifyInstance) {
  // Junta de uma vez os avulsos que são a mesma pessoa de um cadastrado (ou de um avulso mais antigo): mesmo nome e
  // gênero, anos compatíveis. `dryRun` (padrão) só lista. Cada junção é uma transação: o que conflita é pulado.
  app.post('/athletes/guests/merge-duplicates', async (request, reply) => {
    const { dryRun } = duplicatesBody.parse(request.body ?? {})
    const tenantId = requestTenantId(request)
    const { plan, view } = await loadDuplicatePlan(tenantId)
    if (dryRun) return reply.send({ dryRun: true, pairs: view, merged: 0, skipped: [] })
    const { merged, skipped } = await applyDuplicatePlan(plan)
    return reply.send({ dryRun: false, pairs: view, merged, skipped })
  })

  app.post('/athletes/:id/merge', async (request, reply) => {
    const { id } = params.parse(request.params)
    const { targetAthleteId } = body.parse(request.body)
    if (await assertInTenant([{ kind: 'athlete', id: targetAthleteId }], requestTenantId(request))) {
      return reply.status(404).send({ error: 'Atleta de destino não encontrado.', code: 'TARGET_NOT_FOUND' })
    }

    try {
      const result = await db.transaction(async (tx) => {
        await lockGuests(tx)
        return mergeInTx(tx, id, targetAthleteId)
      })
      return reply.send(result)
    } catch (err) {
      return sendMergeError(err, reply)
    }
  })

  // Edita o avulso (nome, ano, gênero). Nome que cai em outro atleta do mesmo gênero (e anos compatíveis) pede
  // confirmação: 409 NAME_CONFLICT com os dados dele; reenviar com `mergeIntoId` edita e junta numa transação.
  app.put('/athletes/:id/guest', async (request, reply) => {
    const { id } = params.parse(request.params)
    const input = editBody.parse(request.body)
    const tenantId = requestTenantId(request)
    if (input.birthYear != null && input.birthYear > new Date().getFullYear()) {
      return reply.status(400).send({ error: 'Ano de nascimento no futuro.', code: 'VALIDATION_ERROR' })
    }
    const name = input.name?.replace(/\s+/g, ' ')
    if (name !== undefined && fold(name).split(' ').filter(Boolean).length < 2) {
      return reply.status(400).send({ error: 'Informe nome e sobrenome.', code: 'VALIDATION_ERROR' })
    }
    if (input.mergeIntoId && await assertInTenant([{ kind: 'athlete', id: input.mergeIntoId }], tenantId)) {
      return reply.status(404).send({ error: 'Atleta de destino não encontrado.', code: 'TARGET_NOT_FOUND' })
    }

    try {
      const result = await db.transaction(async (tx) => {
        await lockGuests(tx)
        const [source] = await tx.select({ id: athletes.id, guest: athletes.guest, name: athletes.name, gender: athletes.gender, birthYear: athletes.birthYear, guestTenantId: athletes.guestTenantId })
          .from(athletes).where(and(eq(athletes.id, id), isNull(athletes.deletedAt))).for('update')
        if (!source) throw new MergeError(404, 'ATHLETE_NOT_FOUND', 'Jogador avulso não encontrado.')
        if (!source.guest) throw new MergeError(409, 'ATHLETE_NOT_GUEST', 'Só um jogador avulso pode ser editado aqui.')
        const next = { name: name ?? source.name, gender: input.gender ?? source.gender, birthYear: input.birthYear === undefined ? source.birthYear : input.birthYear }

        if (!input.mergeIntoId) {
          // Homônimos: avulsos da mesma federação e cadastrados do perfil, do mesmo gênero.
          const candidates = await tx.select({ id: athletes.id, name: athletes.name, gender: athletes.gender, birthYear: athletes.birthYear, guest: athletes.guest, publicCode: athletes.publicCode })
            .from(athletes).where(and(isNull(athletes.deletedAt), ne(athletes.id, id), eq(athletes.gender, next.gender),
              or(and(eq(athletes.guest, true), eq(athletes.guestTenantId, source.guestTenantId ?? '')), and(eq(athletes.guest, false), eq(athletes.tenantId, tenantId))))).orderBy(athletes.createdAt)
          const clash = matchGuest(candidates, next)
          if (clash) {
            const regs = await tx.select({ tournament: tournaments.name, category: tournamentCategories.name })
              .from(tournamentRegistrations)
              .innerJoin(tournamentCategories, eq(tournamentCategories.id, tournamentRegistrations.categoryId))
              .innerJoin(tournaments, eq(tournaments.id, tournamentCategories.tournamentId))
              .leftJoin(pairs, eq(pairs.id, tournamentRegistrations.pairId))
              .where(and(isNull(tournamentRegistrations.deletedAt), ne(tournamentRegistrations.status, 'rejected'),
                or(eq(tournamentRegistrations.athleteId, clash.id), eq(pairs.athlete1Id, clash.id), eq(pairs.athlete2Id, clash.id)))).limit(10)
            throw new MergeError(409, 'NAME_CONFLICT', `Já existe ${clash.name} com esses dados.`, {
              candidate: { id: clash.id, name: clash.name, gender: clash.gender, birthYear: clash.birthYear, guest: clash.guest, publicCode: clash.publicCode, registrations: regs.map((r) => `${r.tournament} — ${r.category}`) },
            })
          }
        }

        await tx.update(athletes).set({ ...next, updatedAt: new Date() }).where(eq(athletes.id, id))
        if (!input.mergeIntoId) return { id, ...next, merged: false as const }
        const merged = await mergeInTx(tx, id, input.mergeIntoId)
        return { id: merged.target.id, name: merged.target.name, merged: true as const }
      })
      return reply.send(result)
    } catch (err) {
      return sendMergeError(err, reply)
    }
  })
}
