import { and, inArray, eq, isNull } from 'drizzle-orm'
import { db } from '../db/index.js'
import {
  athleteAffiliations,
  athletes,
  clubs,
  draws,
  matches,
  pairs,
  pointRules,
  rankings,
  tournamentCategories,
  tournamentRegistrations,
  tournaments,
} from '../db/schema.js'
import type { ResourceKind, ResourceRef } from '../domain/tenant-scope.js'

// Dono (tenant) de cada recurso com id no caminho ou no corpo. Recurso inexistente não aparece na resposta.

type Owner = { id: string; tenantId: string }

const OWNER_LOOKUPS: Record<ResourceKind, (ids: string[]) => Promise<Owner[]>> = {
  athlete: (ids) => db.select({ id: athletes.id, tenantId: athletes.tenantId }).from(athletes).where(inArray(athletes.id, ids)),
  club: (ids) => db.select({ id: clubs.id, tenantId: clubs.tenantId }).from(clubs).where(inArray(clubs.id, ids)),
  pair: (ids) => db.select({ id: pairs.id, tenantId: pairs.tenantId }).from(pairs).where(inArray(pairs.id, ids)),
  affiliation: (ids) =>
    db.select({ id: athleteAffiliations.id, tenantId: athleteAffiliations.tenantId }).from(athleteAffiliations).where(inArray(athleteAffiliations.id, ids)),
  tournament: (ids) => db.select({ id: tournaments.id, tenantId: tournaments.tenantId }).from(tournaments).where(inArray(tournaments.id, ids)),
  category: (ids) =>
    db
      .select({ id: tournamentCategories.id, tenantId: tournaments.tenantId })
      .from(tournamentCategories)
      .innerJoin(tournaments, eq(tournamentCategories.tournamentId, tournaments.id))
      .where(inArray(tournamentCategories.id, ids)),
  draw: (ids) =>
    db
      .select({ id: draws.id, tenantId: tournaments.tenantId })
      .from(draws)
      .innerJoin(tournamentCategories, eq(draws.categoryId, tournamentCategories.id))
      .innerJoin(tournaments, eq(tournamentCategories.tournamentId, tournaments.id))
      .where(inArray(draws.id, ids)),
  match: (ids) =>
    db
      .select({ id: matches.id, tenantId: tournaments.tenantId })
      .from(matches)
      .innerJoin(draws, eq(matches.drawId, draws.id))
      .innerJoin(tournamentCategories, eq(draws.categoryId, tournamentCategories.id))
      .innerJoin(tournaments, eq(tournamentCategories.tournamentId, tournaments.id))
      .where(inArray(matches.id, ids)),
  registration: (ids) =>
    db
      .select({ id: tournamentRegistrations.id, tenantId: tournaments.tenantId })
      .from(tournamentRegistrations)
      .innerJoin(tournamentCategories, eq(tournamentRegistrations.categoryId, tournamentCategories.id))
      .innerJoin(tournaments, eq(tournamentCategories.tournamentId, tournaments.id))
      .where(inArray(tournamentRegistrations.id, ids)),
  ranking: (ids) => db.select({ id: rankings.id, tenantId: rankings.tenantId }).from(rankings).where(inArray(rankings.id, ids)),
  pointRule: (ids) =>
    db
      .select({ id: pointRules.id, tenantId: rankings.tenantId })
      .from(pointRules)
      .innerJoin(rankings, eq(pointRules.rankingId, rankings.id))
      .where(inArray(pointRules.id, ids)),
}

/** Cada ref que existe, com o tenant dono, na ordem dos refs. */
async function ownersOf(refs: ResourceRef[]): Promise<Array<{ ref: ResourceRef; tenantId: string }>> {
  const idsByKind = new Map<ResourceKind, Set<string>>()
  for (const ref of refs) {
    const ids = idsByKind.get(ref.kind) ?? new Set<string>()
    ids.add(ref.id)
    idsByKind.set(ref.kind, ids)
  }

  const tenantByRef = new Map<string, string>()
  for (const [kind, ids] of idsByKind) {
    for (const owner of await OWNER_LOOKUPS[kind]([...ids])) tenantByRef.set(`${kind}:${owner.id}`, owner.tenantId)
  }

  return refs.flatMap((ref) => {
    const tenantId = tenantByRef.get(`${ref.kind}:${ref.id}`)
    return tenantId === undefined ? [] : [{ ref, tenantId }]
  })
}

/** Tenants donos dos recursos (sem repetir). Lista vazia se nenhum recurso existe. */
export async function ownerTenantIds(refs: ResourceRef[]): Promise<string[]> {
  if (refs.length === 0) return []
  return [...new Set((await ownersOf(refs)).map((owner) => owner.tenantId))]
}

/** Primeiro recurso existente que é de outro tenant, ou null. Para IDs no corpo da requisição. */
export async function assertInTenant(refs: ResourceRef[], tenantId: string): Promise<ResourceRef | null> {
  if (refs.length === 0) return null
  const foreign = (await ownersOf(refs)).find((owner) => owner.tenantId !== tenantId)
  return foreign?.ref ?? null
}

/** Verdadeiro se algum recurso é de um torneio oculto do público (torneio, categoria, chave, partida ou inscrição). */
export async function anyHiddenTournament(refs: ResourceRef[]): Promise<boolean> {
  const ids = (kind: ResourceKind) => [...new Set(refs.filter((r) => r.kind === kind).map((r) => r.id))]
  const hidden = and(eq(tournaments.hidden, true), isNull(tournaments.deletedAt))
  const checks: Array<Promise<{ id: string }[]>> = []
  if (ids('tournament').length) checks.push(db.select({ id: tournaments.id }).from(tournaments).where(and(inArray(tournaments.id, ids('tournament')), hidden)))
  if (ids('category').length) {
    checks.push(db.select({ id: tournamentCategories.id }).from(tournamentCategories)
      .innerJoin(tournaments, eq(tournamentCategories.tournamentId, tournaments.id)).where(and(inArray(tournamentCategories.id, ids('category')), hidden)))
  }
  if (ids('draw').length) {
    checks.push(db.select({ id: draws.id }).from(draws)
      .innerJoin(tournamentCategories, eq(draws.categoryId, tournamentCategories.id))
      .innerJoin(tournaments, eq(tournamentCategories.tournamentId, tournaments.id)).where(and(inArray(draws.id, ids('draw')), hidden)))
  }
  if (ids('match').length) {
    checks.push(db.select({ id: matches.id }).from(matches)
      .innerJoin(draws, eq(matches.drawId, draws.id))
      .innerJoin(tournamentCategories, eq(draws.categoryId, tournamentCategories.id))
      .innerJoin(tournaments, eq(tournamentCategories.tournamentId, tournaments.id)).where(and(inArray(matches.id, ids('match')), hidden)))
  }
  if (ids('registration').length) {
    checks.push(db.select({ id: tournamentRegistrations.id }).from(tournamentRegistrations)
      .innerJoin(tournamentCategories, eq(tournamentRegistrations.categoryId, tournamentCategories.id))
      .innerJoin(tournaments, eq(tournamentCategories.tournamentId, tournaments.id)).where(and(inArray(tournamentRegistrations.id, ids('registration')), hidden)))
  }
  return (await Promise.all(checks)).some((rows) => rows.length > 0)
}
