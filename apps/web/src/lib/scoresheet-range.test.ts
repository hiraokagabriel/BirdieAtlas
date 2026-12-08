import { describe, expect, it } from 'vitest'
import type { QueueMatch } from './live'
import { NO_RANGE, filterByRange, hasRange, isInvertedRange, BLANK_PHASES, blankSheets, isOpenMatch, orderForPrint, parseBlankRequest, parseIncludeOpen, parseRange, sheetRoundTitle } from './scoresheet-range'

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

describe('jogos não consolidados', () => {
  const q = (o: Partial<QueueMatch>) => ({ matchId: 'x', categoryName: 'A', round: 1, position: 1, scheduledAt: null, participant1: 'Ana', participant2: 'Bia', ...o }) as QueueMatch
  it('lê o parâmetro abertos', () => {
    expect(parseIncludeOpen({ abertos: '1' })).toBe(true)
    expect(parseIncludeOpen({ abertos: '0' })).toBe(false)
    expect(parseIncludeOpen({})).toBe(false)
  })
  it('detecta lado indefinido', () => {
    expect(isOpenMatch(q({}))).toBe(false)
    expect(isOpenMatch(q({ participant2: '' }))).toBe(true)
    expect(isOpenMatch(q({ ready: false }))).toBe(true)
  })
  it('ordena sem horário por categoria, primeira fase primeiro e posição', () => {
    const out = orderForPrint([
      q({ matchId: 'final-A', categoryName: 'A', round: 1, position: 1 }),
      q({ matchId: 'semi2-A', categoryName: 'A', round: 2, position: 2 }),
      q({ matchId: 'semi1-A', categoryName: 'A', round: 2, position: 1 }),
      q({ matchId: 'timed', scheduledAt: '2026-12-12T13:00:00Z', categoryName: 'Z' }),
      q({ matchId: 'b', categoryName: 'B', round: 1 }),
    ])
    expect(out.map((m) => m.matchId)).toEqual(['timed', 'semi1-A', 'semi2-A', 'final-A', 'b'])
  })
})

describe('título da fase e súmulas em branco', () => {
  it('numera a eliminatória, menos a final', () => {
    expect(sheetRoundTitle({ roundLabel: 'Oitavas de final', round: 4, position: 3, stage: 'knockout' })).toBe('Oitavas de final 3')
    expect(sheetRoundTitle({ roundLabel: 'Quartas de final', round: 3, position: 2, stage: null })).toBe('Quartas de final 2')
    expect(sheetRoundTitle({ roundLabel: 'Rodada 5', round: 5, position: 2, stage: null })).toBe('Rodada 5')
    expect(sheetRoundTitle({ roundLabel: 'Final', round: 1, position: 1, stage: 'knockout' })).toBe('Final')
    expect(sheetRoundTitle({ roundLabel: 'Grupo A · Rodada 1', round: 1, position: 2, stage: 'group' })).toBe('Grupo A · Rodada 1')
  })
  it('lê o pedido de súmulas em branco', () => {
    expect(parseBlankRequest({ branco: 'Duplas Masculinas B', fase: 'oitavas' })).toEqual({ category: 'Duplas Masculinas B', phase: 'oitavas', count: 8 })
    expect(parseBlankRequest({ branco: 'X', fase: 'quartas', qtd: '3' })?.count).toBe(3)
    expect(parseBlankRequest({ branco: 'X', fase: 'quartas', qtd: '999' })?.count).toBe(4)
    expect(parseBlankRequest({ branco: '', fase: 'oitavas' })).toBeNull()
    expect(parseBlankRequest({ branco: 'X', fase: 'nada' })).toBeNull()
  })
  it('gera as súmulas numeradas e sem nomes', () => {
    const sheets = blankSheets('t1', { category: 'Duplas Masculinas B', phase: 'oitavas', count: 3 })
    expect(sheets.map(sheetRoundTitle)).toEqual(['Oitavas de final 1', 'Oitavas de final 2', 'Oitavas de final 3'])
    expect(sheets.every((s) => s.participant1 === '' && s.participant2 === '' && s.scheduledAt === null)).toBe(true)
    expect(new Set(sheets.map((s) => s.matchId)).size).toBe(3)
    expect(sheetRoundTitle(blankSheets('t1', { category: 'A', phase: 'final', count: 1 })[0]!)).toBe('Final')
    expect(sheetRoundTitle(blankSheets('t1', { category: 'A', phase: 'terceiro', count: 1 })[0]!)).toBe('Disputa de 3º lugar')
    expect(BLANK_PHASES.length).toBe(5)
  })
})
