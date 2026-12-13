import { randomUUID } from 'crypto'
import { eq } from 'drizzle-orm'
import { matches, matchLiveStates, matchResultEvents, matchResults } from '../db/schema.js'
import {
  findOwnerTournament, isTournamentLocked, saveMatchResult, TOURNAMENT_LOCKED_MESSAGE, type Executor,
} from './match-result.js'

// Cancelar uma partida (status 'cancelled' + motivo). Não decide nada pela chave: ninguém avança e a partida não conta
// na classificação. Se ela já tinha resultado, o resultado é desfeito pelo mesmo caminho da correção (cascata e ressorteio
// de grupos), e isso só acontece depois de o admin confirmar. Reabrir devolve a partida a pendente.

type MatchRow = typeof matches.$inferSelect

export type CancelOutcome =
  | { ok: true; match: MatchRow; resetMatchIds: string[]; tournamentId: string | null }
  | { ok: false; status: 400 | 404 | 409 | 422; error: string; code?: string }

const FINISHED = ['completed', 'walkover', 'retired']

/** Partidas seguintes (vencedor e perdedor) que já começaram ou têm resultado e perderiam o avanço desta. */
async function downstreamStarted(ex: Executor, match: MatchRow): Promise<number> {
  let count = 0
  const seen = new Set<string>()
  const queue = [match.nextMatchId, match.loserNextMatchId].filter((id): id is string => id !== null)
  while (queue.length) {
    const id = queue.shift()!
    if (seen.has(id)) continue
    seen.add(id)
    const [next] = await ex.select().from(matches).where(eq(matches.id, id))
    if (!next) continue
    if (next.status === 'in_progress' || FINISHED.includes(next.status)) count++
    for (const n of [next.nextMatchId, next.loserNextMatchId]) if (n) queue.push(n)
  }
  return count
}

export async function cancelMatch(
  ex: Executor, matchId: string, input: { reason: string; confirmResult?: boolean; reseed?: boolean },
): Promise<CancelOutcome> {
  const [match] = await ex.select().from(matches).where(eq(matches.id, matchId)).for('update')
  if (!match) return { ok: false, status: 404, error: 'Match not found' }
  const owner = await findOwnerTournament(ex, match.drawId)
  if (owner && isTournamentLocked(owner.status)) return { ok: false, status: 409, error: TOURNAMENT_LOCKED_MESSAGE, code: 'TOURNAMENT_LOCKED' }
  if (match.status === 'cancelled') return { ok: false, status: 409, error: 'Esta partida já está cancelada.', code: 'ALREADY_CANCELLED' }
  // W.O. de chave (um lado só) é a partida que não se joga; cancelá-la não faz sentido.
  if (match.status === 'walkover' && (match.registration1Id === null || match.registration2Id === null)) {
    return { ok: false, status: 422, error: 'Esta partida é um W.O. de chave (sem adversário) e não se cancela.', code: 'BYE_MATCH' }
  }

  const prevResults = await ex.select().from(matchResults).where(eq(matchResults.matchId, matchId))
  let resetMatchIds: string[] = []
  if (prevResults.length > 0) {
    if (!input.confirmResult) {
      const downstream = await downstreamStarted(ex, match)
      return {
        ok: false, status: 409, code: 'CANCEL_RESULT_CONFIRM_REQUIRED',
        error: 'Esta partida já tem resultado. Cancelar apaga o placar e desfaz o avanço dos jogadores' +
          (downstream > 0 ? `: ${downstream === 1 ? '1 partida seguinte já jogada ou em andamento volta' : `${downstream} partidas seguintes já jogadas ou em andamento voltam`} a pendente e perde${downstream === 1 ? '' : 'm'} o resultado` : '') +
          (match.stage === 'group' ? '. Sendo partida de grupo, a classificação muda e as vagas já preenchidas da eliminatória podem ser ressorteadas' : '') +
          '. Confirme para continuar.',
      }
    }
    const undone = await saveMatchResult(ex, matchId, null, 'dialog', { reseed: input.reseed })
    if (!undone.ok) return undone
    resetMatchIds = undone.resetMatchIds
  } else {
    await ex.delete(matchLiveStates).where(eq(matchLiveStates.matchId, matchId))
  }

  const [before] = await ex.select().from(matches).where(eq(matches.id, matchId))
  // A partida cancelada libera horário e quadra.
  await ex.update(matches)
    .set({ status: 'cancelled', cancelReason: input.reason, scheduledAt: null, courtNumber: null, plannedCourt: null, updatedAt: new Date() })
    .where(eq(matches.id, matchId))
  await ex.insert(matchResultEvents).values({
    id: randomUUID(), matchId, source: 'dialog', courtNumber: match.courtNumber,
    previousStatus: before?.status ?? match.status, previousSets: [], nextStatus: 'cancelled', nextSets: [], resetMatchCount: 0,
  })
  return { ok: true, match: { ...match, status: 'cancelled', cancelReason: input.reason, scheduledAt: null, courtNumber: null, plannedCourt: null }, resetMatchIds, tournamentId: owner?.id ?? null }
}

export async function reopenMatch(ex: Executor, matchId: string): Promise<CancelOutcome> {
  const [match] = await ex.select().from(matches).where(eq(matches.id, matchId)).for('update')
  if (!match) return { ok: false, status: 404, error: 'Match not found' }
  const owner = await findOwnerTournament(ex, match.drawId)
  if (owner && isTournamentLocked(owner.status)) return { ok: false, status: 409, error: TOURNAMENT_LOCKED_MESSAGE, code: 'TOURNAMENT_LOCKED' }
  if (match.status !== 'cancelled') return { ok: false, status: 409, error: 'Esta partida não está cancelada.', code: 'NOT_CANCELLED' }
  await ex.update(matches).set({ status: 'pending', cancelReason: null, updatedAt: new Date() }).where(eq(matches.id, matchId))
  await ex.insert(matchResultEvents).values({
    id: randomUUID(), matchId, source: 'dialog', courtNumber: null,
    previousStatus: 'cancelled', previousSets: [], nextStatus: 'pending', nextSets: [], resetMatchCount: 0,
  })
  return { ok: true, match: { ...match, status: 'pending', cancelReason: null }, resetMatchIds: [], tournamentId: owner?.id ?? null }
}
