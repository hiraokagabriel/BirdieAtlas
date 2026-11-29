import { and, asc, eq, inArray, isNull, sql } from 'drizzle-orm'
import { db } from '../db/index.js'
import { draws, matches, tournamentCategories, tournamentRegistrations, tournaments } from '../db/schema.js'
import { selectRegistrations } from '../db/registrations.js'
import { allocateCourts, type CourtAssignment } from '../domain/court-allocation.js'

type Executor = Pick<typeof db, 'select' | 'update' | 'execute'>

/**
 * Dá quadra às próximas partidas da fila nas quadras livres do torneio (regra em `domain/court-allocation.ts`).
 * Roda dentro da transação de quem liberou a quadra ou mudou a fila. Sem `court_count` (agenda automática
 * nunca aplicada) ou com torneio encerrado ou cancelado, não faz nada.
 */
export async function fillFreeCourts(ex: Executor, tournamentId: string): Promise<CourtAssignment[]> {
  // Uma distribuição por torneio de cada vez: duas quadras liberadas juntas não chamam a mesma partida.
  // shortcut: a trava vem depois da trava da partida em `saveMatchResult`; um deadlock raro (resultado de
  // partida sem quadra no topo da fila ao mesmo tempo que outra termina) é abortado pelo Postgres. Se aparecer,
  // pegar a trava do torneio antes da partida em todos os escritores.
  await ex.execute(sql`select pg_advisory_xact_lock(hashtext(${'courts:' + tournamentId}))`)
  const [tournament] = await ex.select({ courtCount: tournaments.courtCount, status: tournaments.status })
    .from(tournaments).where(and(eq(tournaments.id, tournamentId), isNull(tournaments.deletedAt)))
  if (!tournament?.courtCount || tournament.status === 'completed' || tournament.status === 'cancelled') return []

  const categories = await ex.select({ id: tournamentCategories.id }).from(tournamentCategories)
    .where(and(eq(tournamentCategories.tournamentId, tournamentId), isNull(tournamentCategories.deletedAt)))
  if (!categories.length) return []
  const drawRows = await ex.select({ id: draws.id, categoryId: draws.categoryId }).from(draws)
    .where(inArray(draws.categoryId, categories.map((c) => c.id))).orderBy(asc(draws.generatedAt), asc(draws.id))
  // Uma chave por categoria, a mais antiga: a mesma regra da agenda automática.
  const drawIds = new Map<string, string>()
  for (const d of drawRows) if (!drawIds.has(d.categoryId)) drawIds.set(d.categoryId, d.id)
  if (!drawIds.size) return []

  const matchRows = await ex.select().from(matches).where(inArray(matches.drawId, [...drawIds.values()]))
  const registrationIds = [...new Set(matchRows.flatMap((m) => [m.registration1Id, m.registration2Id]).filter((id): id is string => id !== null))]
  const registrations = registrationIds.length
    ? await selectRegistrations(inArray(tournamentRegistrations.id, registrationIds), { includeDeleted: true, executor: ex })
    : []
  const athletesByRegistrationId = new Map(registrations.map((r) => [r.id, r.athlete2Id ? [r.athleteId, r.athlete2Id] : [r.athleteId]]))

  const now = new Date()
  // Pendente que perdeu um lado na cascata (vencedor anterior mudou) devolve a quadra.
  for (const m of matchRows) {
    if (m.status === 'pending' && m.courtNumber !== null && (!m.registration1Id || !m.registration2Id)) {
      await ex.update(matches).set({ courtNumber: null, updatedAt: now }).where(eq(matches.id, m.id))
      m.courtNumber = null
    }
  }
  const assignments = allocateCourts({ courts: tournament.courtCount, matches: matchRows, athletesByRegistrationId })
  for (const a of assignments) {
    await ex.update(matches).set({ courtNumber: a.courtNumber, updatedAt: now }).where(eq(matches.id, a.matchId))
  }
  return assignments
}
