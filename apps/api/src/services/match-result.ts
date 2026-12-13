import { randomUUID } from 'crypto'
import { and, eq, isNull, lt } from 'drizzle-orm'
import { db } from '../db/index.js'
import {
  draws, matches, matchLiveStates, matchResultEvents, matchResults, tournamentCategories, tournaments,
} from '../db/schema.js'
import { openQualifierSlotIds } from '../db/qualifier-slots.js'
import { getSlotForPosition } from '../domain/bracket.js'
import { syncQualifierSlots } from './qualifier-slots.js'
import { fillGroupSlots, planGroupReseed, type GroupReseedChange } from './knockout-slots.js'
import { runAutoSchedule, startAtNotBefore } from './schedule.js'
import { DEFAULT_SCORING, scoringOfMatch as scoringOfMatchRule, validateSets, type ScoringRule } from '@birdie-atlas/validators'

// Resultado oficial de uma partida: grava os sets, faz o vencedor avançar e desfaz em cascata o que
// dependia de um vencedor anterior. É a única implementação: a rota de resultado e o encerramento
// de uma partida ao vivo passam por `saveMatchResult`. Placar provisório (match_live_states) nunca
// é lido aqui nem pelos cálculos de colocação e pontos.

/** `db` ou uma transação. */
export type Executor = Pick<typeof db, 'select' | 'insert' | 'update' | 'delete'>

export interface ResultSetInput {
  setNumber: number
  score1: number
  score2: number
}

export interface ResultInput {
  sets: ResultSetInput[]
  status: 'completed' | 'walkover' | 'retired'
}

/** De onde veio a gravação, para o histórico: diálogo de resultado do admin ou encerramento ao vivo. */
export type ResultSource = 'dialog' | 'live'

const setsOf = (rows: readonly ResultSetInput[]) =>
  [...rows].sort((a, b) => a.setNumber - b.setNumber).map(({ setNumber, score1, score2 }) => ({ setNumber, score1, score2 }))

export function getWinnerSlot(sets: { score1: number; score2: number }[]): 1 | 2 | null {
  const wins1 = sets.filter((s) => s.score1 > s.score2).length
  const wins2 = sets.filter((s) => s.score2 > s.score1).length
  return wins1 > wins2 ? 1 : wins2 > wins1 ? 2 : null
}

type MatchRow = typeof matches.$inferSelect

export interface OwnerTournament {
  id: string
  status: typeof tournaments.$inferSelect.status
}

/** Torneio dono da partida (ignora torneio excluído). */
export async function findOwnerTournament(ex: Pick<typeof db, 'select'>, drawId: string): Promise<OwnerTournament | undefined> {
  const [owner] = await ex.select({ id: tournaments.id, status: tournaments.status })
    .from(draws)
    .innerJoin(tournamentCategories, eq(tournamentCategories.id, draws.categoryId))
    .innerJoin(tournaments, eq(tournaments.id, tournamentCategories.tournamentId))
    .where(and(eq(draws.id, drawId), isNull(tournaments.deletedAt)))
  return owner
}

/**
 * Pontuação da partida: a da fase (grupos ou rodada da chave), se a categoria definiu uma, senão a da categoria
 * (padrão 21 pontos, teto 30, melhor de 3). Use dentro de transação.
 */
export async function scoringOfMatch(ex: Pick<typeof db, 'select'>, match: { drawId: string; stage: string | null; round: number }): Promise<ScoringRule> {
  const [row] = await ex.select({ pointsPerSet: tournamentCategories.pointsPerSet, setPointCap: tournamentCategories.setPointCap, setsToWin: tournamentCategories.setsToWin, roundScoring: tournamentCategories.roundScoring })
    .from(draws).innerJoin(tournamentCategories, eq(tournamentCategories.id, draws.categoryId)).where(eq(draws.id, match.drawId))
    // Trava compartilhada: um PATCH da pontuação espera o resultado (ou o ponto ao vivo) que validou pela regra atual.
    .for('share', { of: tournamentCategories })
  if (!row) return DEFAULT_SCORING
  return scoringOfMatchRule({ pointsPerSet: row.pointsPerSet, setPointCap: row.setPointCap, setsToWin: row.setsToWin }, row.roundScoring, match)
}

export const TOURNAMENT_LOCKED_MESSAGE = 'O torneio está encerrado. Reabra-o para alterar resultados.'

export function isTournamentLocked(status: OwnerTournament['status']): boolean {
  return status === 'completed' || status === 'cancelled'
}

/** O que o fechamento do grupo fez na eliminatória: vagas preenchidas e, se houve, a agenda dessas vagas. */
export interface KnockoutSlotsReport {
  filled: string[]
  /** Partidas agendadas da chave, com os parâmetros salvos da última agenda. */
  scheduled?: number
  /** O torneio nunca aplicou uma agenda automática, então não há parâmetros para reaproveitar. */
  scheduleWarning?: 'SCHEDULE_PARAMS_MISSING'
}

export type SaveResultOutcome =
  | { ok: true; match: MatchRow; results: (typeof matchResults.$inferSelect)[]; tournamentId: string | null; resetMatchIds: string[]; knockoutSlots: KnockoutSlotsReport }
  | { ok: false; status: 400 | 404 | 409 | 422; error: string; code?: string }

/**
 * Grava o resultado. Deve rodar numa transação: trava a linha da partida (`FOR UPDATE`), então
 * resultado, placar ao vivo e início/fim de partida da mesma partida se serializam.
 */
/** `body` nulo cancela o resultado: a partida volta a pendente e a cascata desfaz o que dependia dele. */
export async function saveMatchResult(
  ex: Executor, matchId: string, body: ResultInput | null, source: ResultSource,
  /** `reseed`: aceita mudar os classificados já colocados na eliminatória (as partidas afetadas voltam a pendente). */
  options: { reseed?: boolean } = {},
): Promise<SaveResultOutcome> {
  const [match] = await ex.select().from(matches).where(eq(matches.id, matchId)).for('update')
  if (!match) return { ok: false, status: 404, error: 'Match not found' }

  if (match.status === 'cancelled' && body) {
    return { ok: false, status: 409, error: 'Esta partida está cancelada. Reabra o jogo para lançar o resultado.', code: 'MATCH_CANCELLED' }
  }

  // Vaga de outra categoria ainda sem colocado: a partida só joga quando o adversário existir.
  const sides = [match.registration1Id, match.registration2Id].filter((id): id is string => id !== null)
  if ((await openQualifierSlotIds(ex, sides)).size > 0) {
    return { ok: false, status: 422, error: 'Esta partida tem uma vaga de outra categoria ainda a definir.', code: 'QUALIFIER_SLOT_PENDING' }
  }

  // Torneio encerrado: mudar resultado deixaria final_placement e pontos desatualizados.
  const owner = await findOwnerTournament(ex, match.drawId)
  if (owner && isTournamentLocked(owner.status)) {
    return { ok: false, status: 409, error: TOURNAMENT_LOCKED_MESSAGE, code: 'TOURNAMENT_LOCKED' }
  }

  // Grupos e suíço: trava a chave (a mesma trava da geração da fase seguinte) antes de checar as travas abaixo.
  if (match.stage === 'group' || match.stage === 'swiss') {
    await ex.select({ id: draws.id }).from(draws).where(eq(draws.id, match.drawId)).for('update')
  }

  // Grupos + eliminatória: dá para corrigir um resultado de grupo depois de as vagas estarem preenchidas. Se isso muda um
  // classificado, é preciso confirmar (`reseed`): a vaga é esvaziada, o que dependia dela volta a pendente e a vaga é preenchida de novo.
  // Eliminatória legada (sem origem de vaga): qualquer resultado de grupo fica travado, como antes.
  let reseedChanges: GroupReseedChange[] = []
  if (match.stage === 'group' && match.groupKey) {
    const knockoutRows = await ex.select({ slot1Source: matches.slot1Source, slot2Source: matches.slot2Source })
      .from(matches).where(and(eq(matches.drawId, match.drawId), eq(matches.stage, 'knockout')))
    if (knockoutRows.length > 0 && knockoutRows.every((k) => k.slot1Source === null && k.slot2Source === null)) {
      return { ok: false, status: 409, error: 'A eliminatória já foi gerada. Refaça a chave para alterar resultados dos grupos.', code: 'GROUPS_LOCKED' }
    }
    reseedChanges = await planGroupReseed(ex, match.drawId, match.groupKey, { matchId, status: body?.status ?? 'pending', sets: body?.sets ?? [] })
    if (reseedChanges.length > 0 && !options.reseed) {
      return {
        ok: false, status: 409, code: 'GROUPS_RESEED_REQUIRED',
        error: `Esta alteração muda os classificados do Grupo ${match.groupKey}: ${reseedChanges.length === 1 ? '1 vaga' : `${reseedChanges.length} vagas`} da eliminatória será ressorteada e as partidas dela voltam a pendente.`,
      }
    }
  }

  // Eliminatória de grupos: partida com um lado ainda à espera do fim do grupo não pode ser jogada.
  if (match.stage === 'knockout' && ((match.registration1Id === null && match.slot1Source) || (match.registration2Id === null && match.slot2Source))) {
    return { ok: false, status: 422, error: 'Esta partida ainda aguarda o fim de um grupo.', code: 'GROUP_SLOT_PENDING' }
  }

  // Suíço: depois que a rodada seguinte existe, mudar uma anterior desmancharia os pareamentos.
  if (match.stage === 'swiss') {
    const [later] = await ex.select({ id: matches.id }).from(matches)
      .where(and(eq(matches.drawId, match.drawId), lt(matches.round, match.round))).limit(1)
    if (later) {
      return { ok: false, status: 409, error: 'A próxima rodada já foi gerada. Refaça a chave para alterar resultados de rodadas anteriores.', code: 'ROUND_LOCKED' }
    }
  }

  // Resultado normal segue a pontuação da categoria (W.O. e desistência têm parciais livres).
  if (body?.status === 'completed') {
    const invalid = validateSets([...body.sets].sort((a, b) => a.setNumber - b.setNumber), await scoringOfMatch(ex, match))
    if (invalid) return { ok: false, status: 422, error: invalid, code: 'INVALID_SCORE' }
  }

  const newWinner = body ? getWinnerSlot(body.sets) : null
  if (body && !newWinner) return { ok: false, status: 400, error: 'Cannot determine winner from sets' }
  const newWinnerRegId = newWinner === 1 ? match.registration1Id : match.registration2Id

  const newLoserRegId = newWinner === 1 ? match.registration2Id : match.registration1Id

  const prevResults = await ex.select().from(matchResults).where(eq(matchResults.matchId, matchId))
  if (!body && !prevResults.length) return { ok: false, status: 409, error: 'Esta partida não tem resultado para cancelar.', code: 'NO_RESULT' }
  const prevWinner = prevResults.length ? getWinnerSlot(prevResults) : null
  const prevWinnerRegId = prevWinner === 1 ? match.registration1Id : match.registration2Id
  const prevLoserRegId = prevWinner === 1 ? match.registration2Id : match.registration1Id
  const winnerChanged = prevResults.length > 0 && (!body || prevWinnerRegId !== newWinnerRegId)

  const resetMatchIds: string[] = []
  // Só as partidas que de fato perderam resultado ou placar ao vivo (as demais só tiveram um slot limpo).
  const undoneMatchIds: string[] = []
  if (winnerChanged) {
    if (match.nextMatchId) await cascadeReset(ex, match.nextMatchId, prevWinnerRegId, resetMatchIds, undoneMatchIds)
    // Eliminação dupla: o perdedor anterior também sai da partida para onde tinha caído.
    if (match.loserNextMatchId) await cascadeReset(ex, match.loserNextMatchId, prevLoserRegId, resetMatchIds, undoneMatchIds)
  }
  if (prevResults.length) await ex.delete(matchResults).where(eq(matchResults.matchId, matchId))

  // Um resultado oficial substitui qualquer placar provisório da partida.
  await ex.delete(matchLiveStates).where(eq(matchLiveStates.matchId, matchId))

  const status = body?.status ?? 'pending'
  await ex.update(matches).set({ status, updatedAt: new Date() }).where(eq(matches.id, matchId))
  const results = body
    ? await ex.insert(matchResults).values(
      body.sets.map((s) => ({ id: randomUUID(), matchId, setNumber: s.setNumber, score1: s.score1, score2: s.score2 })),
    ).returning()
    : []

  if (match.nextMatchId && body) {
    // `nextSlot` guardado (eliminação dupla); sem ele, vale a regra da eliminação simples (posição ímpar = slot 1).
    const column = slotColumn(match.nextSlot, legacySlotOf(match.position))
    await ex.update(matches).set({ [column]: newWinnerRegId, updatedAt: new Date() }).where(eq(matches.id, match.nextMatchId))
  }
  if (match.loserNextMatchId && newLoserRegId && body) {
    await ex.update(matches).set({ [slotColumn(match.loserNextSlot, 1)]: newLoserRegId, updatedAt: new Date() }).where(eq(matches.id, match.loserNextMatchId))
  }
  if (match.stage === 'grand_final') {
    if (newWinner) await syncGrandFinalReset(ex, match, newWinner, resetMatchIds, undoneMatchIds)
    else await clearResetMatch(ex, match.drawId, resetMatchIds, undoneMatchIds)
  }

  // Ressorteio: o classificado antigo sai da vaga (e do que dependia dele); o preenchimento abaixo põe o novo.
  for (const change of reseedChanges) await cascadeReset(ex, change.matchId, change.registrationId, resetMatchIds, undoneMatchIds)

  // Grupo terminou com este resultado: o classificado de cada colocação entra na eliminatória (mesma transação).
  const filled = match.stage === 'group' && match.groupKey ? await fillGroupSlots(ex, match.drawId, match.groupKey) : []
  const knockoutSlots: KnockoutSlotsReport = { filled }
  // Vagas novas entram na agenda salva do torneio, sem mexer no que já tem horário. Não grava os parâmetros: quem grava é a rota.
  if (filled.length > 0 && owner) {
    const [saved] = await ex.select({ params: tournaments.lastScheduleParams }).from(tournaments).where(eq(tournaments.id, owner.id))
    if (saved?.params) {
      const outcome = await runAutoSchedule(ex, owner.id, {
        ...saved.params,
        startAt: startAtNotBefore(saved.params.startAt, new Date()),
        reschedule: false,
        dryRun: false,
      }, { lock: false, onlyDrawId: match.drawId, recordParams: false })
      if (outcome.ok) knockoutSlots.scheduled = outcome.payload.assignments.filter((a) => a.drawId === match.drawId).length
    } else {
      knockoutSlots.scheduleWarning = 'SCHEDULE_PARAMS_MISSING'
    }
  }

  // Desfazer, corrigir ou encerrar muda o colocado da chave: as vagas de outras categorias acompanham, na mesma transação.
  const [owned] = await ex.select({ categoryId: draws.categoryId }).from(draws).where(eq(draws.id, match.drawId))
  if (owned) await syncQualifierSlots(ex, owned.categoryId)

  // Histórico na mesma transação: se a gravação falhar, o registro também não existe.
  await ex.insert(matchResultEvents).values({
    id: randomUUID(),
    matchId,
    source,
    courtNumber: match.courtNumber,
    previousStatus: match.status,
    previousSets: setsOf(prevResults),
    nextStatus: status,
    nextSets: body ? setsOf(body.sets) : [],
    resetMatchCount: undoneMatchIds.length,
  })

  return { ok: true, match: { ...match, status }, results, tournamentId: owner?.id ?? null, resetMatchIds, knockoutSlots }
}

/** Eliminação simples: posição ímpar ocupa o slot 1 da partida seguinte, par o slot 2. */
function legacySlotOf(position: number): 1 | 2 {
  return getSlotForPosition(position) === 'registration1Id' ? 1 : 2
}

function slotColumn(slot: number | null | undefined, fallback: 1 | 2): 'registration1Id' | 'registration2Id' {
  return (slot ?? fallback) === 1 ? 'registration1Id' : 'registration2Id'
}

/** Partida que perde resultado ou placar ao vivo na cascata ganha um evento 'cascade' no histórico. */
async function logCascade(ex: Executor, match: MatchRow, prevResults: readonly ResultSetInput[], undoneMatchIds: string[]): Promise<void> {
  if (!prevResults.length && match.status !== 'in_progress') return
  await ex.insert(matchResultEvents).values({
    id: randomUUID(),
    matchId: match.id,
    source: 'cascade',
    courtNumber: match.courtNumber,
    previousStatus: match.status,
    previousSets: setsOf(prevResults),
    nextStatus: 'pending',
    nextSets: [],
  })
  undoneMatchIds.push(match.id)
}

/** Limpa a partida de reset da grande final (resultado, placar provisório e participantes). */
async function clearResetMatch(ex: Executor, drawId: string, resetMatchIds: string[], undoneMatchIds: string[]): Promise<void> {
  const [reset] = await ex.select().from(matches).where(and(eq(matches.drawId, drawId), eq(matches.stage, 'grand_final_reset')))
  if (!reset || (reset.registration1Id === null && reset.registration2Id === null)) return
  await logCascade(ex, reset, await ex.select().from(matchResults).where(eq(matchResults.matchId, reset.id)), undoneMatchIds)
  await ex.delete(matchResults).where(eq(matchResults.matchId, reset.id))
  await ex.delete(matchLiveStates).where(eq(matchLiveStates.matchId, reset.id))
  await ex.update(matches).set({ registration1Id: null, registration2Id: null, status: 'pending', updatedAt: new Date() }).where(eq(matches.id, reset.id))
  resetMatchIds.push(reset.id)
}

/**
 * Grande final com reset: se quem veio da chave dos perdedores (lado 2) vence, os dois jogam de novo na partida de
 * reset; se o campeão dos vencedores vence, não há reset. Mudar o resultado desfaz o que dependia dele.
 */
async function syncGrandFinalReset(ex: Executor, final: MatchRow, winnerSlot: 1 | 2, resetMatchIds: string[], undoneMatchIds: string[]): Promise<void> {
  const [reset] = await ex.select().from(matches).where(and(eq(matches.drawId, final.drawId), eq(matches.stage, 'grand_final_reset')))
  if (!reset) return
  if (winnerSlot !== 2) {
    await clearResetMatch(ex, final.drawId, resetMatchIds, undoneMatchIds)
    return
  }
  const same = reset.registration1Id === final.registration1Id && reset.registration2Id === final.registration2Id
  if (same) return
  await clearResetMatch(ex, final.drawId, resetMatchIds, undoneMatchIds)
  await ex.update(matches)
    .set({ registration1Id: final.registration1Id, registration2Id: final.registration2Id, status: 'pending', updatedAt: new Date() })
    .where(eq(matches.id, reset.id))
}

export async function cascadeReset(ex: Executor, matchId: string, regIdToRemove: string | null, resetMatchIds: string[], undoneMatchIds: string[]): Promise<void> {
  const [match] = await ex.select().from(matches).where(eq(matches.id, matchId))
  if (!match) return
  const isSlot1 = match.registration1Id === regIdToRemove
  const isSlot2 = match.registration2Id === regIdToRemove
  if (!isSlot1 && !isSlot2) return
  const prevResults = await ex.select().from(matchResults).where(eq(matchResults.matchId, matchId))
  const prevWinner = prevResults.length ? getWinnerSlot(prevResults) : null
  const prevWinnerRegId = prevWinner === 1 ? match.registration1Id : match.registration2Id
  const prevLoserRegId = prevWinner === 1 ? match.registration2Id : match.registration1Id
  await logCascade(ex, match, prevResults, undoneMatchIds)
  await ex.delete(matchResults).where(eq(matchResults.matchId, matchId))
  // Partida seguinte que estava ao vivo perde o adversário: o placar provisório deixa de valer.
  await ex.delete(matchLiveStates).where(eq(matchLiveStates.matchId, matchId))
  await ex.update(matches)
    // Perdeu um lado: deixa de estar chamada e devolve a quadra.
    .set({ [isSlot1 ? 'registration1Id' : 'registration2Id']: null, status: 'pending', courtNumber: null, updatedAt: new Date() })
    .where(eq(matches.id, matchId))
  resetMatchIds.push(matchId)
  if (match.nextMatchId && prevWinnerRegId) await cascadeReset(ex, match.nextMatchId, prevWinnerRegId, resetMatchIds, undoneMatchIds)
  if (match.loserNextMatchId && prevLoserRegId && prevResults.length) await cascadeReset(ex, match.loserNextMatchId, prevLoserRegId, resetMatchIds, undoneMatchIds)
  // A grande final perdeu um participante: o reset (se existia) não vale mais.
  if (match.stage === 'grand_final') await clearResetMatch(ex, match.drawId, resetMatchIds, undoneMatchIds)
}
