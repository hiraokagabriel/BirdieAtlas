import { describe, expect, it } from 'vitest'
import type { BracketMatch } from './bracket'
import { emptyPositions, layoutChanges, layoutOf, layoutOptions, sameGroupPositions, setSlot, slotKey } from './knockout-layout'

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
