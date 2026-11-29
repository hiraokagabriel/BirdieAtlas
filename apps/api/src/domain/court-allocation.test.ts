import { describe, expect, it } from 'vitest'
import { allocateCourts, type AllocationMatch } from './court-allocation.js'

const match = (over: Partial<AllocationMatch> & { id: string }): AllocationMatch => ({
  drawId: 'd1',
  round: 2,
  position: 1,
  status: 'pending',
  registration1Id: `${over.id}-r1`,
  registration2Id: `${over.id}-r2`,
  scheduledAt: null,
  courtNumber: null,
  ...over,
})

const athletes = (matches: AllocationMatch[]) =>
  new Map(matches.flatMap((m) => [m.registration1Id, m.registration2Id]).filter((id): id is string => !!id).map((id) => [id, [`a-${id}`]]))

describe('allocateCourts', () => {
  it('preenche as quadras livres na ordem da fila', () => {
    const matches = [match({ id: 'm1', position: 1 }), match({ id: 'm2', position: 2 }), match({ id: 'm3', position: 3 })]
    expect(allocateCourts({ courts: 2, matches, athletesByRegistrationId: athletes(matches) })).toEqual([
      { matchId: 'm1', courtNumber: 1 },
      { matchId: 'm2', courtNumber: 2 },
    ])
  })

  it('quadra de partida pendente ou em andamento está ocupada; a de partida encerrada fica livre', () => {
    const matches = [
      match({ id: 'live', status: 'in_progress', courtNumber: 1 }),
      match({ id: 'done', status: 'completed', courtNumber: 2 }),
      match({ id: 'next', position: 2 }),
    ]
    expect(allocateCourts({ courts: 2, matches, athletesByRegistrationId: athletes(matches) })).toEqual([{ matchId: 'next', courtNumber: 2 }])
  })

  it('pula partida sem os dois lados e atleta que já está em quadra', () => {
    const live = match({ id: 'live', status: 'in_progress', courtNumber: 1 })
    const matches = [
      live,
      match({ id: 'half', registration2Id: null }),
      match({ id: 'sameAthlete', registration1Id: live.registration1Id, position: 2 }),
      match({ id: 'ok', position: 3 }),
    ]
    expect(allocateCourts({ courts: 3, matches, athletesByRegistrationId: athletes(matches) })).toEqual([{ matchId: 'ok', courtNumber: 2 }])
  })

  it('não coloca o mesmo atleta em duas quadras na mesma rodada de atribuição', () => {
    const a = match({ id: 'a' })
    const matches = [a, match({ id: 'b', registration1Id: a.registration2Id, position: 2 }), match({ id: 'c', position: 3 })]
    expect(allocateCourts({ courts: 3, matches, athletesByRegistrationId: athletes(matches) })).toEqual([
      { matchId: 'a', courtNumber: 1 },
      { matchId: 'c', courtNumber: 2 },
    ])
  })

  it('ordena por horário estimado, depois fase (primeira fase antes)', () => {
    const matches = [
      match({ id: 'semi', round: 1 }),
      match({ id: 'quarter', round: 2, position: 2 }),
      match({ id: 'early', round: 1, position: 3, scheduledAt: new Date('2026-12-01T10:00:00Z') }),
    ]
    expect(allocateCourts({ courts: 3, matches, athletesByRegistrationId: athletes(matches) }).map((a) => a.matchId)).toEqual(['early', 'quarter', 'semi'])
  })

  it('pendente que perdeu um lado (cascata) não segura a quadra', () => {
    const matches = [match({ id: 'undone', courtNumber: 1, registration2Id: null }), match({ id: 'next', position: 2 })]
    expect(allocateCourts({ courts: 1, matches, athletesByRegistrationId: athletes(matches) })).toEqual([{ matchId: 'next', courtNumber: 1 }])
  })

  it('atleta em partida em andamento sem quadra não é chamado', () => {
    const live = match({ id: 'live', status: 'in_progress' })
    const matches = [live, match({ id: 'partner', registration1Id: live.registration2Id }), match({ id: 'ok', position: 2 })]
    expect(allocateCourts({ courts: 2, matches, athletesByRegistrationId: athletes(matches) })).toEqual([{ matchId: 'ok', courtNumber: 1 }])
  })

  it('sem quadras configuradas não atribui nada', () => {
    const matches = [match({ id: 'm1' })]
    expect(allocateCourts({ courts: 0, matches, athletesByRegistrationId: athletes(matches) })).toEqual([])
  })
})
