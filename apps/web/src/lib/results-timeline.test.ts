import { describe, expect, it } from 'vitest'
import { buildResultsTimeline, type TimelineBracket } from './results-timeline'

const reg = (id: string, name: string) => ({ id, athleteId: `a-${id}`, athlete2Id: null, seed: null, athleteName: name, athlete2Name: null })

const bracket: TimelineBracket = {
  category: { id: 'c1', name: 'Simples Masculino' },
  registrations: [reg('r1', 'Ana'), reg('r2', 'Bia'), reg('r3', 'Cris'), reg('r4', 'Dani')],
  matches: [
    { id: 'm-final', round: 1, position: 1, status: 'completed', registration1Id: 'r1', registration2Id: 'r3', updatedAt: '2026-01-01T12:00:00Z' },
    { id: 'm-semi1', round: 2, position: 1, status: 'completed', registration1Id: 'r1', registration2Id: 'r2', updatedAt: '2026-01-01T10:00:00Z' },
    { id: 'm-semi2', round: 2, position: 2, status: 'walkover', registration1Id: 'r3', registration2Id: 'r4', updatedAt: '2026-01-01T11:00:00Z' },
    { id: 'm-bye', round: 2, position: 3, status: 'walkover', registration1Id: 'r1', registration2Id: null, updatedAt: '2026-01-01T09:00:00Z' },
    { id: 'm-pending', round: 2, position: 4, status: 'pending', registration1Id: 'r2', registration2Id: 'r4', updatedAt: '2026-01-01T13:00:00Z' },
  ],
  results: [
    { matchId: 'm-semi1', setNumber: 2, score1: 18, score2: 21 },
    { matchId: 'm-semi1', setNumber: 1, score1: 21, score2: 15 },
    { matchId: 'm-semi1', setNumber: 3, score1: 21, score2: 17 },
    { matchId: 'm-final', setNumber: 1, score1: 21, score2: 10 },
    { matchId: 'm-final', setNumber: 2, score1: 21, score2: 12 },
  ],
}

describe('buildResultsTimeline', () => {
  it('lista só partidas encerradas, sem bye, da mais antiga para a mais recente', () => {
    expect(buildResultsTimeline([bracket]).map((r) => r.matchId)).toEqual(['m-semi1', 'm-semi2', 'm-final'])
  })

  it('lê vencedor e sets em ordem, e marca W.O.', () => {
    const [semi1, semi2, final] = buildResultsTimeline([bracket])
    expect(semi1).toMatchObject({ winner: 1, score: '21-15 · 18-21 · 21-17', kind: 'played', side1: 'Ana', side2: 'Bia', phase: 'Semifinal' })
    expect(semi2).toMatchObject({ winner: null, score: '', kind: 'walkover' })
    expect(final).toMatchObject({ winner: 1, phase: 'Final', categoryName: 'Simples Masculino' })
  })

  it('mistura categorias na mesma linha do tempo', () => {
    const other: TimelineBracket = { ...bracket, category: { id: 'c2', name: 'Simples Feminino' }, matches: [{ ...bracket.matches[0]!, id: 'x', updatedAt: '2026-01-01T09:30:00Z' }] }
    expect(buildResultsTimeline([bracket, other]).map((r) => r.matchId)).toEqual(['x', 'm-semi1', 'm-semi2', 'm-final'])
  })
})
