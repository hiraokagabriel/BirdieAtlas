import { and, eq, inArray, isNotNull } from 'drizzle-orm'
import { z } from 'zod'
import { draws, matches, tournamentCategories, tournaments } from '../db/schema.js'
import { buildGroupKnockoutDefs, type SlotRef } from '../domain/groups.js'
import { checkLayout, moveByes, type FirstRoundSources } from '../domain/knockout-byes.js'
import type { SlotSource } from '../domain/groups.js'
import { scheduleConflicts, type ScheduleConflict } from '../domain/knockout-conflicts.js'
import { fillGroupSlots } from './knockout-slots.js'
import { findOwnerTournament, isTournamentLocked, TOURNAMENT_LOCKED_MESSAGE, type Executor } from './match-result.js'

export const knockoutByesBodySchema = z.object({
  /** Posições (1 = topo) das partidas da primeira fase que ficam com W.O.; a mesma quantidade de hoje. */
  byePositions: z.array(z.number().int().min(1)).min(1).max(64),
})

export const knockoutLayoutBodySchema = z.object({
  /** Vaga de cada lado da primeira fase: `slots[p - 1]` é o lado 1 da partida p; `slots[n - p]`, o lado 2. `null` = BYE. */
  slots: z.array(z.object({ groupKey: z.string().trim().min(1).max(4), rank: z.number().int().min(1).max(32) }).nullable()).min(2).max(128),
  /** Horário e quadra das partidas da primeira fase (por posição); só as listadas mudam. Partida com W.O. não tem horário. */
  schedule: z.array(z.object({
    position: z.number().int().min(1),
    scheduledAt: z.string().datetime({ offset: true }).nullable(),
    courtNumber: z.number().int().min(1).max(99).nullable(),
  })).max(64).optional(),
  /** Só calcula e devolve os avisos: nada é gravado. */
  dryRun: z.boolean().optional(),
})
export type KnockoutScheduleEdit = NonNullable<z.infer<typeof knockoutLayoutBodySchema>['schedule']>[number]

export type KnockoutByesOutcome =
  | { status: 200; body: { byePositions: number[]; sameGroupFirstRound: number; conflicts: ScheduleConflict[] } }
  | { status: 404 | 409 | 422; body: { error: string; code: string } }

const refused = (status: 404 | 409 | 422, code: string, error: string): KnockoutByesOutcome => ({ status, body: { error, code } })

type Rows = (typeof matches.$inferSelect)[]

/**
 * Chave travada e checagens comuns: grupos + eliminatória gerada e nenhuma partida dela começada (em andamento ou com
 * resultado). Vaga já preenchida pelos grupos, horário e quadra podem existir: a escrita refaz as vagas.
 */
async function loadEditable(tx: Executor, drawId: string): Promise<{ error: KnockoutByesOutcome } | { rows: Rows; first: Rows }> {
  const [draw] = await tx.select().from(draws).where(eq(draws.id, drawId)).for('update')
  if (!draw) return { error: refused(404, 'DRAW_NOT_FOUND', 'Draw not found') }
  const owner = await findOwnerTournament(tx, draw.id)
  if (owner && isTournamentLocked(owner.status)) return { error: refused(409, 'TOURNAMENT_LOCKED', TOURNAMENT_LOCKED_MESSAGE) }
  const [category] = await tx.select().from(tournamentCategories).where(eq(tournamentCategories.id, draw.categoryId))
  if (category?.drawType !== 'group_then_elimination') return { error: refused(409, 'NOT_GROUP_FORMAT', 'Esta categoria não tem fase de grupos.') }

  const rows = await tx.select().from(matches).where(and(eq(matches.drawId, drawId), eq(matches.stage, 'knockout')))
  if (rows.length === 0) return { error: refused(409, 'KNOCKOUT_NOT_GENERATED', 'A eliminatória ainda não foi gerada.') }
  // W.O. de chave (lado único, sem resultado) não conta; W.O. lançado como resultado tem os dois lados.
  const started = rows.some((m) =>
    m.status === 'in_progress' || m.status === 'completed' || m.status === 'retired' ||
    (m.status === 'walkover' && m.registration1Id !== null && m.registration2Id !== null))
  if (started) {
    return { error: refused(409, 'KNOCKOUT_STARTED', 'A eliminatória já tem partida em andamento ou com resultado. Só dá para mudar a chave antes de qualquer jogo dela começar.') }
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
  const maxRound = Math.max(...rows.map((m) => m.round))
  const now = new Date()
  for (const def of defs) {
    const row = rows.find((m) => m.round === def.round && m.position === def.position)
    if (!row) continue
    // Partida que virou W.O. não se joga: perde horário e quadra.
    const clear = def.round === maxRound && def.status === 'walkover' ? { scheduledAt: null, courtNumber: null, plannedCourt: null } : {}
    await tx.update(matches)
      .set({ slot1Source: def.slot1Source, slot2Source: def.slot2Source, status: def.status, updatedAt: now, ...clear })
      .where(eq(matches.id, row.id))
  }
  // Vagas já preenchidas seguem a ordem antiga: esvazia e preenche de novo os grupos já terminados.
  if (rows.some((m) => m.registration1Id !== null || m.registration2Id !== null)) {
    await tx.update(matches).set({ registration1Id: null, registration2Id: null, updatedAt: now })
      .where(and(eq(matches.drawId, drawId), eq(matches.stage, 'knockout')))
    const groupKeys = new Set(matchesSources.flatMap((m) => [m.slot1?.groupKey, m.slot2?.groupKey]).filter((g): g is string => !!g))
    for (const key of groupKeys) await fillGroupSlots(tx, drawId, key)
  }
  const sameGroupFirstRound = matchesSources.filter((m) => m.slot1 && m.slot2 && m.slot1.groupKey === m.slot2.groupKey).length
  const byePositions = matchesSources.filter((m) => (m.slot1 === null) !== (m.slot2 === null)).map((m) => m.position).sort((a, b) => a - b)
  return { byePositions, sameGroupFirstRound }
}

/** Avisos de horário da primeira fase (já gravada na transação) contra o resto da agenda do torneio. */
async function conflictsOf(tx: Executor, drawId: string): Promise<ScheduleConflict[]> {
  const owner = await findOwnerTournament(tx, drawId)
  if (!owner) return []
  const [tournament] = await tx.select({ courtCount: tournaments.courtCount }).from(tournaments).where(eq(tournaments.id, owner.id))
  const timed = await tx.select({
    id: matches.id, drawId: matches.drawId, stage: matches.stage, round: matches.round, position: matches.position, status: matches.status,
    scheduledAt: matches.scheduledAt, courtNumber: matches.courtNumber, groupKey: matches.groupKey,
    slot1Source: matches.slot1Source, slot2Source: matches.slot2Source,
  }).from(matches)
    .innerJoin(draws, eq(draws.id, matches.drawId))
    .innerJoin(tournamentCategories, eq(tournamentCategories.id, draws.categoryId))
    .where(and(eq(tournamentCategories.tournamentId, owner.id), isNotNull(matches.scheduledAt), inArray(matches.status, ['pending', 'in_progress'])))
  const knockout = timed.filter((m) => m.drawId === drawId && m.stage === 'knockout')
  const firstRound = Math.max(0, ...knockout.map((m) => m.round))
  const edited = knockout.filter((m) => m.round === firstRound)
  const editedIds = new Set(edited.map((m) => m.id))
  return scheduleConflicts(
    edited.map((m) => ({
      id: m.id, position: m.position, scheduledAt: (m.scheduledAt as Date).getTime(), courtNumber: m.courtNumber,
      sourceGroups: [m.slot1Source?.groupKey, m.slot2Source?.groupKey].filter((g): g is string => !!g),
    })),
    timed.filter((m) => !editedIds.has(m.id)).map((m) => ({
      id: m.id, scheduledAt: (m.scheduledAt as Date).getTime(), courtNumber: m.courtNumber,
      // Os grupos só se repetem dentro da mesma chave.
      groupKey: m.drawId === drawId && m.stage === 'group' ? m.groupKey : null,
    })),
    tournament?.courtCount ?? null,
  )
}

/** Grava horário e quadra da primeira fase. Devolve a mensagem de erro, se algo não vale. */
async function writeSchedule(tx: Executor, drawId: string, edits: readonly KnockoutScheduleEdit[]): Promise<string | null> {
  if (edits.length === 0) return null
  const owner = await findOwnerTournament(tx, drawId)
  const [tournament] = owner ? await tx.select({ courtCount: tournaments.courtCount }).from(tournaments).where(eq(tournaments.id, owner.id)) : []
  const rows = await tx.select().from(matches).where(and(eq(matches.drawId, drawId), eq(matches.stage, 'knockout')))
  const firstRound = Math.max(0, ...rows.map((m) => m.round))
  for (const edit of edits) {
    const row = rows.find((m) => m.round === firstRound && m.position === edit.position)
    if (!row) return `A partida ${edit.position} não existe na primeira fase.`
    if (row.status === 'walkover' && (edit.scheduledAt !== null || edit.courtNumber !== null)) return `A partida ${edit.position} é W.O. e não tem horário.`
    if (edit.courtNumber !== null && tournament?.courtCount && edit.courtNumber > tournament.courtCount) {
      return `O torneio tem ${tournament.courtCount} quadra(s); a quadra ${edit.courtNumber} não existe.`
    }
    await tx.update(matches)
      .set({ scheduledAt: edit.scheduledAt ? new Date(edit.scheduledAt) : null, courtNumber: edit.courtNumber, plannedCourt: null, updatedAt: new Date() })
      .where(eq(matches.id, row.id))
  }
  return null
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
  const written = await writeLayout(tx, drawId, loaded.rows, result.matches)
  return { status: 200, body: { ...written, conflicts: await conflictsOf(tx, drawId) } }
}

/**
 * Edição manual da primeira fase: define a vaga de cada lado (colocação de grupo ou BYE). Usa exatamente as vagas
 * de hoje, só em outra ordem. Só antes de a eliminatória começar. Rode dentro de uma transação.
 */
export async function changeKnockoutLayout(
  tx: Executor, drawId: string, next: readonly SlotSource[], schedule: readonly KnockoutScheduleEdit[] = [],
): Promise<KnockoutByesOutcome> {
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
  const written = await writeLayout(tx, drawId, loaded.rows, matchesSources)
  const scheduleProblem = await writeSchedule(tx, drawId, schedule)
  if (scheduleProblem) return refused(422, 'INVALID_SCHEDULE', scheduleProblem)
  return { status: 200, body: { ...written, conflicts: await conflictsOf(tx, drawId) } }
}
