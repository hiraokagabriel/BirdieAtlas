import { describe, expect, it } from 'vitest'
import type { QueueMatch } from './live'
import { NO_RANGE, filterByRange, hasRange, isInvertedRange, parseRange } from './scoresheet-range'

const TZ = 'America/Sao_Paulo'
// -03:00: 13:00Z = 10:00 em São Paulo.
const m = (id: string, scheduledAt: string | null) => ({ matchId: id, scheduledAt }) as QueueMatch
const queue = [
  m('a', '2026-12-12T13:00:00Z'), // 10:00 dia 12
  m('b', '2026-12-12T13:30:00Z'), // 10:30
  m('c', '2026-12-12T14:00:00Z'), // 11:00
  m('d', '2026-12-13T13:00:00Z'), // 10:00 dia 13
  m('e', null),
  m('f', '2026-12-13T02:30:00Z'), // 23:30 do dia 12 em São Paulo
]
const ids = (r: QueueMatch[]) => r.map((x) => x.matchId)

describe('filterByRange', () => {
  it('sem filtro devolve tudo, inclusive sem horário', () => {
    expect(ids(filterByRange(queue, NO_RANGE, TZ))).toEqual(['a', 'b', 'c', 'd', 'e', 'f'])
  })
  it('início inclusive e fim exclusive, em qualquer dia', () => {
    expect(ids(filterByRange(queue, { day: '', from: '10:00', to: '11:00' }, TZ))).toEqual(['a', 'b', 'd'])
  })
  it('filtra por dia no fuso da federação', () => {
    expect(ids(filterByRange(queue, { day: '2026-12-12', from: '', to: '' }, TZ))).toEqual(['a', 'b', 'c', 'f'])
  })
  it('só início ou só fim', () => {
    expect(ids(filterByRange(queue, { day: '2026-12-12', from: '11:00', to: '' }, TZ))).toEqual(['c', 'f'])
    expect(ids(filterByRange(queue, { day: '2026-12-12', from: '', to: '10:30' }, TZ))).toEqual(['a'])
  })
  it('partida sem horário sai com filtro', () => {
    expect(ids(filterByRange([m('e', null)], { day: '', from: '00:00', to: '' }, TZ))).toEqual([])
  })
})

describe('parseRange', () => {
  it('lê os três campos e ignora formato inválido', () => {
    expect(parseRange({ dia: '2026-12-12', de: '10:00', ate: '11:00' })).toEqual({ day: '2026-12-12', from: '10:00', to: '11:00' })
    expect(parseRange({ dia: '12/12', de: '25:00', ate: ['11:00', '12:00'] })).toEqual({ day: '', from: '', to: '11:00' })
    expect(hasRange(parseRange({}))).toBe(false)
  })
  it('detecta intervalo invertido', () => {
    expect(isInvertedRange({ day: '', from: '11:00', to: '10:00' })).toBe(true)
    expect(isInvertedRange({ day: '', from: '10:00', to: '11:00' })).toBe(false)
  })
})
