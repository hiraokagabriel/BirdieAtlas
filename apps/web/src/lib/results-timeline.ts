import { matchWinner, isFinishedStatus, matchTitle, setsOf, type BracketEntry, type BracketMatch, type SetScore } from './bracket'

/** Chave publicada como `GET /tournaments/:id/brackets` devolve (só o que a linha do tempo lê). */
export type TimelineBracket = {
  category: { id: string; name: string }
  matches: (BracketMatch & { updatedAt?: string | null })[]
  registrations: BracketEntry[]
  results: SetScore[]
}

export type TimelineResult = {
  matchId: string
  categoryName: string
  phase: string
  /** Quando o resultado foi gravado (`updatedAt` da partida): a API não guarda a hora de fim. */
  finishedAt: string
  side1: string
  side2: string
  winner: 1 | 2 | null
  /** "21-15 · 18-21 · 21-17"; vazio em W.O. */
  score: string
  kind: 'played' | 'walkover' | 'retired'
}

function sideName(regId: string | null, regs: readonly BracketEntry[]): string {
  const reg = regs.find((r) => r.id === regId)
  if (!reg) return 'A definir'
  if (reg.athleteId === null) return reg.qualifierLabel ?? 'A definir'
  return reg.athlete2Id ? `${reg.athleteName ?? '?'} / ${reg.athlete2Name ?? '?'}` : (reg.athleteName ?? '?')
}

/** Partidas encerradas de todas as chaves publicadas, da mais antiga para a mais recente. Byes (um lado vazio) ficam de fora. */
export function buildResultsTimeline(brackets: readonly TimelineBracket[]): TimelineResult[] {
  const out: TimelineResult[] = []
  for (const { category, matches, registrations, results } of brackets) {
    for (const match of matches) {
      if (!isFinishedStatus(match.status) || !match.updatedAt) continue
      if (match.registration1Id === null || match.registration2Id === null) continue
      const sets = setsOf(match.id, results)
      out.push({
        matchId: match.id,
        categoryName: category.name,
        phase: matchTitle(match),
        finishedAt: match.updatedAt,
        side1: sideName(match.registration1Id, registrations),
        side2: sideName(match.registration2Id, registrations),
        winner: matchWinner(match, sets),
        score: sets.map((s) => `${s.score1}-${s.score2}`).join(' · '),
        kind: match.status === 'walkover' ? 'walkover' : match.status === 'retired' ? 'retired' : 'played',
      })
    }
  }
  return out.sort((a, b) => a.finishedAt.localeCompare(b.finishedAt) || a.matchId.localeCompare(b.matchId))
}
