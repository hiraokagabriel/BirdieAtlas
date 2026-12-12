import { describe, expect, it } from 'vitest'
import type { BracketMatch } from './bracket'
import {
  byePositions, conflictText, emptyPositions, layoutChanges, layoutOf, lockedPositions, layoutOptions, sameGroupPositions, scheduleBody, setSlot, slotKey, timeChanges,
} from './knockout-layout'

const src = (groupKey: string, rank: number) => ({ groupKey, rank })
const m = (position: number, slot1: ReturnType<typeof src> | null, slot2: ReturnType<typeof src> | null): BracketMatch =>
  ({ id: `m${position}`, round: 2, position, status: 'pending', registration1Id: null, registration2Id: null, slot1Source: slot1, slot2Source: slot2 })

// Partida 1: A1 x BYE; partida 2: B2 x C2 (lados 1 e 2).
const first = [m(1, src('A', 1), null), m(2, src('B', 2), src('C', 2))]

describe('layoutOf', () => {
  it('lado 1 da partida p é o índice p-1 e o lado 2 é n-p', () => {
    expect(layoutOf(first).map(slotKey)).toEqual(['A:1', 'B:2', 'C:2', 'bye'])
  })
})

describe('setSlot', () => {
  const slots = layoutOf(first)

  it('troca com quem tinha a vaga', () => {
    const out = setSlot(slots, 0, 'B:2')
    expect(out.map(slotKey)).toEqual(['B:2', 'A:1', 'C:2', 'bye'])
  })

  it('BYE vai para o lado escolhido e a vaga antiga ocupa o lugar do BYE', () => {
    const out = setSlot(slots, 2, 'bye')
    expect(out.map(slotKey)).toEqual(['A:1', 'B:2', 'bye', 'C:2'])
  })

  it('mantém as mesmas vagas', () => {
    const out = setSlot(slots, 1, 'C:2')
    expect(out.map(slotKey).sort()).toEqual(slots.map(slotKey).sort())
  })
})

describe('layoutChanges', () => {
  it('lista só os lados que mudaram, com antes e depois', () => {
    const before = layoutOf(first)
    const after = setSlot(before, 2, 'bye')
    expect(layoutChanges(before, after)).toEqual([
      { position: 1, side: 2, before: 'BYE', after: '2º do Grupo C' },
      { position: 2, side: 2, before: '2º do Grupo C', after: 'BYE' },
    ])
    expect(layoutChanges(before, before)).toEqual([])
  })
})

describe('layoutOptions e checagens', () => {
  it('opções sem repetir, BYE por último', () => {
    expect(layoutOptions(layoutOf(first)).map((o) => o.label)).toEqual(['1º do Grupo A', '2º do Grupo B', '2º do Grupo C', 'BYE'])
  })

  it('acha colegas de grupo e BYE contra BYE', () => {
    expect(sameGroupPositions([src('A', 1), src('B', 1), src('A', 2), src('B', 2)])).toEqual([])
    expect(sameGroupPositions([src('A', 1), src('B', 1), src('B', 2), src('A', 2)])).toEqual([1, 2])
    expect(emptyPositions([null, src('A', 1), src('B', 1), null])).toEqual([1])
  })
})

describe('horário da primeira fase', () => {
  const before = { 1: { at: '', court: '' }, 2: { at: '2026-12-10T14:00', court: '1' } }

  it('acha as partidas com W.O.', () => {
    expect(byePositions(layoutOf(first))).toEqual([1])
  })

  it('lista só o que mudou e manda só as jogáveis', () => {
    const after = { 1: { at: '2026-12-10T15:00', court: '' }, 2: { at: '2026-12-10T14:00', court: '2' } }
    expect(timeChanges(before, after, []).map((c) => c.position)).toEqual([1, 2])
    expect(scheduleBody(before, after, [1])).toEqual([{ position: 2, scheduledAt: new Date('2026-12-10T14:00').toISOString(), courtNumber: 2 }])
  })

  it('partida que vira W.O. perde o horário', () => {
    expect(timeChanges(before, before, [2])).toEqual([{ position: 2, before: expect.stringContaining('quadra 1'), after: 'sem horário' }])
  })

  it('texto do aviso', () => {
    expect(conflictText({ kind: 'courts', at: '2026-12-10T14:00:00.000Z', positions: [1, 2], count: 3, limit: 2 })).toContain('só 2 quadra(s)')
  })
})

describe('lockedPositions', () => {
  const at = (round: number, position: number, status: string, r1: string | null = null, r2: string | null = null): BracketMatch =>
    ({ id: `r${round}p${position}`, round, position, status, registration1Id: r1, registration2Id: r2 })

  it('nada começou: nada travado; W.O. de chave (lado único) não conta', () => {
    expect(lockedPositions([at(3, 1, 'pending'), at(3, 2, 'walkover', 'x'), at(3, 3, 'pending'), at(3, 4, 'pending'), at(2, 1, 'pending'), at(2, 2, 'pending')], 3)).toEqual([])
  })

  it('partida concluída trava a si e a vizinha que alimenta a mesma partida seguinte', () => {
    const tree = [at(3, 1, 'completed', 'a', 'b'), at(3, 2, 'pending'), at(3, 3, 'pending'), at(3, 4, 'pending'), at(2, 1, 'pending'), at(2, 2, 'pending')]
    expect(lockedPositions(tree, 3)).toEqual([1])
  })

  it('partida da rodada seguinte começada trava as duas que a alimentam', () => {
    const tree = [at(3, 1, 'completed', 'a', 'b'), at(3, 2, 'walkover', 'c'), at(3, 3, 'pending'), at(3, 4, 'pending'), at(2, 1, 'in_progress', 'a', 'c'), at(2, 2, 'pending')]
    expect(lockedPositions(tree, 3)).toEqual([1, 2])
  })

  it('W.O. lançado como resultado (dois lados) conta como começada', () => {
    expect(lockedPositions([at(2, 1, 'walkover', 'a', 'b'), at(2, 2, 'pending'), at(1, 1, 'pending')], 2)).toEqual([1])
  })
})
