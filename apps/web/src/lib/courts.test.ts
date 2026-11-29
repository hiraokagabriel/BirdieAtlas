import { describe, expect, it } from 'vitest'
import { allowedCourtNumbers, freeCourtsFor, freeSinceLabel, suggestCourtNumber, type CourtInfo } from './courts'

const court = (n: number, patch: Partial<CourtInfo> = {}): CourtInfo => ({
  courtNumber: n, status: 'free', matchId: null, freeSince: null, reservedFor: [], ...patch,
})

describe('allowedCourtNumbers', () => {
  const courts = [court(1), court(2, { reservedFor: ['a'] }), court(3, { reservedFor: ['a'] }), court(4)]
  it('categoria com quadras exclusivas usa só elas', () => expect(allowedCourtNumbers(courts, 'a')).toEqual([2, 3]))
  it('as demais usam as não reservadas', () => expect(allowedCourtNumbers(courts, 'b')).toEqual([1, 4]))
})

describe('freeCourtsFor', () => {
  it('tira as ocupadas e as não permitidas', () => {
    const courts = [court(1, { status: 'playing' }), court(2, { reservedFor: ['a'] }), court(3), court(4, { status: 'called' })]
    expect(freeCourtsFor(courts, 'b').map((c) => c.courtNumber)).toEqual([3])
    expect(freeCourtsFor(courts, 'a').map((c) => c.courtNumber)).toEqual([2])
  })
})

describe('suggestCourtNumber', () => {
  it('nunca usada vem primeiro', () => {
    expect(suggestCourtNumber([court(1, { freeSince: '2026-01-01T10:00:00Z' }), court(2)])).toBe(2)
  })
  it('entre usadas, a livre há mais tempo', () => {
    expect(suggestCourtNumber([court(1, { freeSince: '2026-01-01T10:30:00Z' }), court(2, { freeSince: '2026-01-01T10:00:00Z' })])).toBe(2)
  })
  it('empate pelo menor número', () => expect(suggestCourtNumber([court(3), court(2)])).toBe(2))
  it('sem livres, nulo', () => expect(suggestCourtNumber([])).toBeNull())
})

describe('freeSinceLabel', () => {
  const now = new Date('2026-01-01T12:00:00Z')
  it('vazio sem data', () => expect(freeSinceLabel(null, now)).toBe(''))
  it('minutos', () => expect(freeSinceLabel('2026-01-01T11:48:00Z', now)).toBe('livre há 12 min'))
  it('horas', () => expect(freeSinceLabel('2026-01-01T10:55:00Z', now)).toBe('livre há 1 h 05 min'))
})
