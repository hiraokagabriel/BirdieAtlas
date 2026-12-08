import { and, eq, inArray, isNull, ne, or } from 'drizzle-orm'
import { db } from '../db/index.js'
import { athletes, pairs, rankingEntries, tournamentCategories, tournamentRegistrations, tournaments } from '../db/schema.js'
import { EMPTY_USAGE, deleteBlocker, type AthleteUsage, type BulkAthletesBody } from '../domain/athlete-usage.js'

/** Inscrições ativas (simples ou em dupla) e linhas de ranking de cada atleta pedido. */
export async function loadUsage(ids: readonly string[]): Promise<Map<string, AthleteUsage>> {
  const usage = new Map<string, AthleteUsage>(ids.map((id) => [id, { registrations: [], rankingEntries: 0 }]))
  if (ids.length === 0) return usage
  const list = [...ids]

  const regs = await db
    .select({
      status: tournamentRegistrations.status,
      athleteId: tournamentRegistrations.athleteId,
      athlete1Id: pairs.athlete1Id,
      athlete2Id: pairs.athlete2Id,
      category: tournamentCategories.name,
      tournament: tournaments.name,
    })
    .from(tournamentRegistrations)
    .innerJoin(tournamentCategories, eq(tournamentCategories.id, tournamentRegistrations.categoryId))
    .innerJoin(tournaments, eq(tournaments.id, tournamentCategories.tournamentId))
    .leftJoin(pairs, eq(pairs.id, tournamentRegistrations.pairId))
    .where(and(
      isNull(tournamentRegistrations.deletedAt), ne(tournamentRegistrations.status, 'rejected'),
      isNull(tournamentCategories.deletedAt), isNull(tournaments.deletedAt),
      or(inArray(tournamentRegistrations.athleteId, list), inArray(pairs.athlete1Id, list), inArray(pairs.athlete2Id, list)),
    ))
  for (const r of regs) {
    for (const id of new Set([r.athleteId, r.athlete1Id, r.athlete2Id])) {
      if (id) usage.get(id)?.registrations.push({ tournament: r.tournament, category: r.category, status: r.status })
    }
  }

  const ranks = await db.select({ a: rankingEntries.athleteId, b: rankingEntries.athlete2Id }).from(rankingEntries)
    .where(or(inArray(rankingEntries.athleteId, list), inArray(rankingEntries.athlete2Id, list)))
  for (const r of ranks) for (const id of new Set([r.a, r.b])) if (id) { const u = usage.get(id); if (u) u.rankingEntries++ }
  return usage
}

export type BulkFailure = { id: string; name: string | null; code: 'ATHLETE_NOT_FOUND' | 'ATHLETE_IN_USE'; error: string }

/** Aplica a ação a cada atleta do perfil; quem não pode (não existe, ou está em uso ao excluir) volta em `failed`. */
export async function applyBulk(tenantId: string, body: BulkAthletesBody): Promise<{ done: string[]; failed: BulkFailure[] }> {
  const ids = [...new Set(body.ids)]
  const found = await db.select({ id: athletes.id, name: athletes.name }).from(athletes)
    .where(and(inArray(athletes.id, ids), eq(athletes.tenantId, tenantId), isNull(athletes.deletedAt)))
  const byId = new Map(found.map((a) => [a.id, a.name]))
  const failed: BulkFailure[] = ids.filter((id) => !byId.has(id)).map((id) => ({ id, name: null, code: 'ATHLETE_NOT_FOUND', error: 'Atleta não encontrado.' }))
  let targets = found.map((a) => a.id)

  if (body.action === 'delete') {
    const usage = await loadUsage(targets)
    targets = targets.filter((id) => {
      const reason = deleteBlocker(usage.get(id) ?? EMPTY_USAGE)
      if (reason) failed.push({ id, name: byId.get(id) ?? null, code: 'ATHLETE_IN_USE', error: reason })
      return !reason
    })
  }
  if (targets.length > 0) {
    const now = new Date()
    const set = body.action === 'delete' ? { deletedAt: now, updatedAt: now } : { active: body.action === 'activate', updatedAt: now }
    await db.update(athletes).set(set).where(and(inArray(athletes.id, targets), eq(athletes.tenantId, tenantId), isNull(athletes.deletedAt)))
  }
  return { done: targets, failed }
}
