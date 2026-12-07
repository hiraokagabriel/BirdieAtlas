import { and, eq } from 'drizzle-orm'
import { z } from 'zod'
import { draws, matches, tournamentCategories } from '../db/schema.js'
import { buildGroupKnockoutDefs, type SlotRef } from '../domain/groups.js'
import { checkLayout, moveByes, type FirstRoundSources } from '../domain/knockout-byes.js'
import type { SlotSource } from '../domain/groups.js'
import { findOwnerTournament, isTournamentLocked, TOURNAMENT_LOCKED_MESSAGE, type Executor } from './match-result.js'

export const knockoutByesBodySchema = z.object({
  /** Posições (1 = topo) das partidas da primeira fase que ficam com W.O.; a mesma quantidade de hoje. */
  byePositions: z.array(z.number().int().min(1)).min(1).max(64),
})

export const knockoutLayoutBodySchema = z.object({
  /** Vaga de cada lado da primeira fase: `slots[p - 1]` é o lado 1 da partida p; `slots[n - p]`, o lado 2. `null` = BYE. */
  slots: z.array(z.object({ groupKey: z.string().trim().min(1).max(4), rank: z.number().int().min(1).max(32) }).nullable()).min(2).max(128),
})

export type KnockoutByesOutcome =
  | { status: 200; body: { byePositions: number[]; sameGroupFirstRound: number } }
  | { status: 404 | 409 | 422; body: { error: string; code: string } }

const refused = (status: 404 | 409 | 422, code: string, error: string): KnockoutByesOutcome => ({ status, body: { error, code } })

type Rows = (typeof matches.$inferSelect)[]

/** Chave travada e checagens comuns: grupos + eliminatória gerada e ainda sem vaga preenchida, resultado, horário ou quadra. */
async function loadEditable(tx: Executor, drawId: string): Promise<{ error: KnockoutByesOutcome } | { rows: Rows; first: Rows }> {
  const [draw] = await tx.select().from(draws).where(eq(draws.id, drawId)).for('update')
  if (!draw) return { error: refused(404, 'DRAW_NOT_FOUND', 'Draw not found') }
  const owner = await findOwnerTournament(tx, draw.id)
  if (owner && isTournamentLocked(owner.status)) return { error: refused(409, 'TOURNAMENT_LOCKED', TOURNAMENT_LOCKED_MESSAGE) }
  const [category] = await tx.select().from(tournamentCategories).where(eq(tournamentCategories.id, draw.categoryId))
  if (category?.drawType !== 'group_then_elimination') return { error: refused(409, 'NOT_GROUP_FORMAT', 'Esta categoria não tem fase de grupos.') }

  const rows = await tx.select().from(matches).where(and(eq(matches.drawId, drawId), eq(matches.stage, 'knockout')))
  if (rows.length === 0) return { error: refused(409, 'KNOCKOUT_NOT_GENERATED', 'A eliminatória ainda não foi gerada.') }
  const started = rows.some((m) =>
    m.registration1Id !== null || m.registration2Id !== null || (m.status !== 'pending' && m.status !== 'walkover') ||
    m.scheduledAt !== null || m.courtNumber !== null || m.plannedCourt !== null)
  if (started) {
    return { error: refused(409, 'KNOCKOUT_STARTED', 'A eliminatória já tem vaga preenchida, horário ou quadra. Remova os horários e só mude a chave antes de os grupos terminarem.') }
  }
  const maxRound = Math.max(...rows.map((m) => m.round))
  return { rows, first: rows.filter((m) => m.round === maxRound) }
}

const sourcesOfRows = (first: Rows): FirstRoundSources[] =>
  first.map((m) => ({ position: m.position, slot1: m.slot1Source ?? null, slot2: m.slot2Source ?? null }))

/** Reconstrói as vagas na ordem da chave e regera as origens (inclui o avanço dos W.O. para a rodada seguinte). */
async function writeLayout(tx: Executor, drawId: string, rows: Rows, matchesSources: readonly FirstRoundSources[]) {
  const size = matchesSources.length * 2
  const slots: (SlotRef | null)[] = new Array(size).fill(null)
  for (const m of matchesSources) {
    if (m.slot1) slots[m.position - 1] = { ...m.slot1, seed: 0 }
    if (m.slot2) slots[size - m.position] = { ...m.slot2, seed: 0 }
  }
  const defs = buildGroupKnockoutDefs(drawId, slots).filter((d) => d.stage === 'knockout')
  const now = new Date()
  for (const def of defs) {
    const row = rows.find((m) => m.round === def.round && m.position === def.position)
    if (!row) continue
    await tx.update(matches)
      .set({ slot1Source: def.slot1Source, slot2Source: def.slot2Source, status: def.status, updatedAt: now })
      .where(eq(matches.id, row.id))
  }
  const sameGroupFirstRound = matchesSources.filter((m) => m.slot1 && m.slot2 && m.slot1.groupKey === m.slot2.groupKey).length
  const byePositions = matchesSources.filter((m) => (m.slot1 === null) !== (m.slot2 === null)).map((m) => m.position).sort((a, b) => a - b)
  return { byePositions, sameGroupFirstRound }
}

/**
 * Troca quais partidas da primeira fase da eliminatória de grupos ficam com W.O. Só antes de a eliminatória
 * começar. Rode dentro de uma transação.
 */
export async function changeKnockoutByes(tx: Executor, drawId: string, byePositions: readonly number[]): Promise<KnockoutByesOutcome> {
  const loaded = await loadEditable(tx, drawId)
  if ('error' in loaded) return loaded.error
  const result = moveByes(sourcesOfRows(loaded.first), byePositions)
  if (!result.ok) return refused(422, 'INVALID_BYES', result.error)
  return { status: 200, body: await writeLayout(tx, drawId, loaded.rows, result.matches) }
}

/**
 * Edição manual da primeira fase: define a vaga de cada lado (colocação de grupo ou BYE). Usa exatamente as vagas
 * de hoje, só em outra ordem. Só antes de a eliminatória começar. Rode dentro de uma transação.
 */
export async function changeKnockoutLayout(tx: Executor, drawId: string, next: readonly SlotSource[]): Promise<KnockoutByesOutcome> {
  const loaded = await loadEditable(tx, drawId)
  if ('error' in loaded) return loaded.error
  const current = sourcesOfRows(loaded.first)
  const size = current.length * 2
  const currentSlots: SlotSource[] = new Array(size).fill(null)
  for (const m of current) {
    currentSlots[m.position - 1] = m.slot1
    currentSlots[size - m.position] = m.slot2
  }
  const problem = checkLayout(currentSlots, next)
  if (problem) return refused(422, 'INVALID_LAYOUT', problem)
  const matchesSources: FirstRoundSources[] = current.map((m) => ({ position: m.position, slot1: next[m.position - 1] ?? null, slot2: next[size - m.position] ?? null }))
  return { status: 200, body: await writeLayout(tx, drawId, loaded.rows, matchesSources) }
}
