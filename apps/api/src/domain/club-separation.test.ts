import { describe, expect, it } from 'vitest'
import { meetingRound, separateGroups, separatePairs, separateSlots, sharesClub, type ClubMap } from './club-separation.js'

// rng determinístico (mulberry32)
function rng(seed: number) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const clubs = (entries: Record<string, string[]>): ClubMap => new Map(Object.entries(entries).map(([id, c]) => [id, new Set(c)]))

describe('sharesClub', () => {
  it('é verdadeiro se há algum clube em comum (duplas têm até dois) e falso sem clube', () => {
    const map = clubs({ a: ['x'], b: ['x', 'y'], c: ['y'], d: [] })
    expect(sharesClub(map, 'a', 'b')).toBe(true)
    expect(sharesClub(map, 'a', 'c')).toBe(false)
    expect(sharesClub(map, 'd', 'd2')).toBe(false)
  })
})

describe('separateSlots', () => {
  const map = clubs({ a1: ['A'], a2: ['A'], a3: ['A'], a4: ['A'], b1: ['B'], b2: ['B'], b3: ['B'], b4: ['B'] })
  const ids = Object.keys(Object.fromEntries([...map.keys()].map((k) => [k, 1])))

  it('com dois clubes de 4 em chave de 8, ninguém do mesmo clube se enfrenta na 1ª rodada nem nas quartas', () => {
    const out = separateSlots(ids, new Set(ids), map, rng(1))
    // A posição p enfrenta a 7 - p. Metades da chave: as posições {0,7,1,6} e {2,5,3,4}.
    for (let i = 0; i < 4; i++) expect(sharesClub(map, out[i]!, out[7 - i]!)).toBe(false)
    for (const half of [[0, 7, 1, 6], [2, 5, 3, 4]]) {
      expect(half.filter((i) => out[i]!.startsWith('a'))).toHaveLength(2)
    }
  })

  it('meetingRound segue o pareamento p x (tamanho - 1 - p)', () => {
    expect(meetingRound(0, 7, 8)).toBe(1)
    expect(meetingRound(0, 6, 8)).toBe(2)
    expect(meetingRound(0, 2, 8)).toBe(3)
    expect(meetingRound(3, 4, 8)).toBe(1)
  })

  it('não mexe em cabeças de chave nem em vagas nulas', () => {
    const slots = ['a1', null, 'a2', 'b1', 'b2', 'a3', 'b3', 'b4']
    const out = separateSlots(slots, new Set(['a2', 'b2', 'a3', 'b3', 'b4']), map, rng(2))
    expect(out[0]).toBe('a1')
    expect(out[1]).toBeNull()
    expect(out[3]).toBe('b1')
    expect([...out].sort()).toEqual([...slots].sort())
  })

  it('sem clubes, devolve a mesma ordem', () => {
    expect(separateSlots(['x', 'y', 'z', 'w'], new Set(['x', 'y', 'z', 'w']), new Map(), rng(3))).toEqual(['x', 'y', 'z', 'w'])
  })
})

describe('separateGroups', () => {
  it('separa o mesmo clube entre os grupos quando dá, mantendo os tamanhos', () => {
    const map = clubs({ a1: ['A'], a2: ['A'], b1: ['B'], b2: ['B'], c1: ['C'], c2: ['C'] })
    const out = separateGroups([['a1', 'a2', 'b1'], ['b2', 'c1', 'c2']], new Set(Object.keys(Object.fromEntries([...map.keys()].map((k) => [k, 1])))), map, rng(4))
    expect(out.map((g) => g.length)).toEqual([3, 3])
    for (const g of out) for (let i = 0; i < g.length; i++) for (let j = i + 1; j < g.length; j++) expect(sharesClub(map, g[i]!, g[j]!)).toBe(false)
  })

  it('melhor esforço: 3 do mesmo clube em 2 grupos deixa só um par junto', () => {
    const map = clubs({ a1: ['A'], a2: ['A'], a3: ['A'], b1: ['B'] })
    const out = separateGroups([['a1', 'a2'], ['a3', 'b1']], new Set(['a1', 'a2', 'a3', 'b1']), map, rng(5))
    const together = out.flatMap((g) => g.filter((id) => id.startsWith('a'))).length
    expect(together).toBe(3)
    expect(out.filter((g) => g.filter((id) => id.startsWith('a')).length === 2)).toHaveLength(1)
  })
})

describe('separatePairs', () => {
  it('desfaz confrontos do mesmo clube na 1ª rodada do suíço e preserva o bye', () => {
    const map = clubs({ a1: ['A'], a2: ['A'], b1: ['B'], b2: ['B'] })
    const out = separatePairs({ pairs: [['a1', 'a2'], ['b1', 'b2']], bye: null }, new Set(['a1', 'a2', 'b1', 'b2']), map, rng(6))
    for (const [x, y] of out.pairs) expect(sharesClub(map, x, y)).toBe(false)
    expect(out.bye).toBeNull()
  })
})
