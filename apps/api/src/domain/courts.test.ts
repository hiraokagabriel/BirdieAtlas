import { describe, expect, it } from 'vitest'
import { allowedCourts, checkCall, courtBoard, suggestCourt, type CourtMatch } from './courts.js'

const m = (over: Partial<CourtMatch> & { id: string }): CourtMatch => ({
  categoryId: 'c1',
  status: 'pending',
  courtNumber: null,
  registration1Id: `${over.id}-r1`,
  registration2Id: `${over.id}-r2`,
  finishedAt: null,
  ...over,
})
const athletes = (ms: CourtMatch[]) =>
  new Map(ms.flatMap((x) => [x.registration1Id, x.registration2Id]).filter((id): id is string => !!id).map((id) => [id, [`a-${id}`]]))
const t = (min: number) => new Date(Date.UTC(2026, 11, 1, 9, min))

describe('allowedCourts', () => {
  const byCat = new Map<string, number[] | null>([['sub15', [3, 4]], ['open', null]])
  it('categoria com quadras exclusivas usa só elas', () => {
    expect(allowedCourts(4, 'sub15', byCat)).toEqual([3, 4])
  })
  it('as demais usam as quadras que ninguém reservou', () => {
    expect(allowedCourts(4, 'open', byCat)).toEqual([1, 2])
    expect(allowedCourts(4, 'sem-config', byCat)).toEqual([1, 2])
  })
  it('ignora quadra exclusiva acima do total do torneio', () => {
    expect(allowedCourts(3, 'sub15', byCat)).toEqual([3])
    // Nenhuma exclusiva dentro da faixa: usa as comuns.
    expect(allowedCourts(2, 'sub15', byCat)).toEqual([1, 2])
  })
})

describe('courtBoard e suggestCourt', () => {
  it('marca em andamento, chamada e livre, com o fim da última partida', () => {
    const ms = [
      m({ id: 'live', status: 'in_progress', courtNumber: 1 }),
      m({ id: 'called', courtNumber: 2 }),
      m({ id: 'old', status: 'completed', courtNumber: 3, finishedAt: t(10) }),
      m({ id: 'new', status: 'completed', courtNumber: 3, finishedAt: t(30) }),
      m({ id: 'undone', courtNumber: 4, registration2Id: null }),
    ]
    const board = courtBoard(4, ms, new Map())
    expect(board.map((c) => [c.courtNumber, c.status, c.matchId, c.freeSince])).toEqual([
      [1, 'playing', 'live', null],
      [2, 'called', 'called', null],
      [3, 'free', null, t(30)],
      [4, 'free', null, null],
    ])
  })

  it('sugere a livre há mais tempo; nunca usada vem antes, empate pelo menor número', () => {
    const ms = [
      m({ id: 'a', status: 'completed', courtNumber: 1, finishedAt: t(40) }),
      m({ id: 'b', status: 'completed', courtNumber: 2, finishedAt: t(20) }),
    ]
    const board = courtBoard(4, ms, new Map())
    expect(suggestCourt(board, [1, 2, 3, 4])).toBe(3)
    expect(suggestCourt(board, [1, 2])).toBe(2)
    expect(suggestCourt(board, [])).toBeNull()
  })
})

describe('checkCall', () => {
  const base = { courtCount: 2, courtsByCategory: new Map<string, number[] | null>() }

  it('sem quadra pedida, chama na sugerida; com quadra pedida, nela', () => {
    const target = m({ id: 'x' })
    const ms = [target, m({ id: 'done', status: 'completed', courtNumber: 1, finishedAt: t(5) })]
    expect(checkCall({ ...base, match: target, matches: ms, athletesByRegistrationId: athletes(ms) })).toEqual({ ok: true, courtNumber: 2 })
    expect(checkCall({ ...base, match: target, matches: ms, athletesByRegistrationId: athletes(ms), requestedCourt: 1 })).toEqual({ ok: true, courtNumber: 1 })
  })

  it('recusa quadra ocupada, fora da categoria e sem quadra livre', () => {
    const target = m({ id: 'x' })
    const ms = [target, m({ id: 'live', status: 'in_progress', courtNumber: 1 }), m({ id: 'called', courtNumber: 2 })]
    const args = { ...base, match: target, matches: ms, athletesByRegistrationId: athletes(ms) }
    expect(checkCall({ ...args, requestedCourt: 1 })).toMatchObject({ ok: false, code: 'COURT_BUSY' })
    expect(checkCall(args)).toMatchObject({ ok: false, code: 'NO_FREE_COURT' })
    expect(checkCall({ ...args, courtsByCategory: new Map([['other', [2]]]), matches: [target], requestedCourt: 2 })).toMatchObject({ ok: false, code: 'COURT_NOT_ALLOWED' })
  })

  it('recusa partida não pendente, sem os dois lados, já chamada ou com atleta ocupado', () => {
    const live = m({ id: 'live', status: 'in_progress' })
    const cases: [CourtMatch, string][] = [
      [m({ id: 'a', status: 'completed' }), 'MATCH_NOT_CALLABLE'],
      [m({ id: 'b', registration2Id: null }), 'MATCH_NOT_READY'],
      [m({ id: 'c', courtNumber: 1 }), 'MATCH_ALREADY_CALLED'],
      [m({ id: 'd', registration1Id: live.registration1Id }), 'ATHLETE_BUSY'],
    ]
    for (const [match, code] of cases) {
      const ms = [live, match]
      expect(checkCall({ ...base, match, matches: ms, athletesByRegistrationId: athletes(ms) })).toMatchObject({ ok: false, code })
    }
  })
})
