import { describe, expect, it } from 'vitest'
import { buildGroupKnockoutDefs, planGroupSlots } from './groups.js'
import { checkLayout, moveByes, type FirstRoundSources } from './knockout-byes.js'

const src = (groupKey: string, rank: number) => ({ groupKey, rank })

// 3 grupos, 2 por grupo: chave de 8 vagas com 2 W.O.
function firstRoundOf(): FirstRoundSources[] {
  const { slots } = planGroupSlots(['A', 'B', 'C'], 2)
  const defs = buildGroupKnockoutDefs('d', slots)
  const maxRound = Math.max(...defs.map((d) => d.round))
  return defs.filter((d) => d.round === maxRound).map((d) => ({ position: d.position, slot1: d.slot1Source, slot2: d.slot2Source }))
}

describe('moveByes', () => {
  it('mantém a quantidade de W.O. e todas as vagas', () => {
    const first = firstRoundOf()
    const current = first.filter((m) => [m.slot1, m.slot2].filter(Boolean).length === 1).map((m) => m.position)
    const gained = first.map((m) => m.position).find((p) => !current.includes(p))!
    const target = [gained, ...current.slice(1)]
    const out = moveByes(first, target)
    expect(out.ok).toBe(true)
    if (!out.ok) return
    const count = (m: FirstRoundSources) => [m.slot1, m.slot2].filter(Boolean).length
    expect(out.matches.filter((m) => count(m) === 1).map((m) => m.position).sort()).toEqual([...target].sort())
    const all = (list: FirstRoundSources[]) => list.flatMap((m) => [m.slot1, m.slot2]).filter(Boolean).map((s) => `${s!.groupKey}${s!.rank}`).sort()
    expect(all(out.matches)).toEqual(all(first))
  })

  it('o W.O. fica com a melhor vaga e a pior vai para quem o perdeu', () => {
    const first: FirstRoundSources[] = [
      { position: 1, slot1: src('A', 1), slot2: null },
      { position: 2, slot1: src('B', 1), slot2: src('C', 2) },
    ]
    const out = moveByes(first, [2])
    expect(out).toEqual({
      ok: true,
      matches: [
        { position: 1, slot1: src('A', 1), slot2: src('C', 2) },
        { position: 2, slot1: src('B', 1), slot2: null },
      ],
    })
  })

  it('recusa quantidade errada, posição inexistente ou repetida', () => {
    const first = firstRoundOf()
    expect(moveByes(first, [1]).ok).toBe(false)
    expect(moveByes(first, [1, 1]).ok).toBe(false)
    expect(moveByes(first, [1, 99]).ok).toBe(false)
  })
})

describe('checkLayout', () => {
  const current = [src('A', 1), src('B', 1), null, src('A', 2)]

  it('aceita a mesma lista em outra ordem', () => {
    expect(checkLayout(current, [null, src('A', 2), src('A', 1), src('B', 1)])).toBeNull()
  })

  it('recusa vaga trocada, a mais ou a menos e tamanho diferente', () => {
    expect(checkLayout(current, [src('A', 1), src('B', 1), src('C', 1), src('A', 2)])).not.toBeNull()
    expect(checkLayout(current, [src('A', 1), src('A', 1), null, src('A', 2)])).not.toBeNull()
    expect(checkLayout(current, [src('A', 1), src('B', 1), null])).not.toBeNull()
  })

  it('recusa partida com BYE dos dois lados', () => {
    // 8 lados: partida 1 = lados 0 e 7
    const eight = [src('A', 1), src('B', 1), src('C', 1), src('A', 2), src('B', 2), src('C', 2), null, null]
    expect(checkLayout(eight, [src('A', 1), src('B', 1), src('C', 1), src('A', 2), src('B', 2), src('C', 2), null, null])).toBeNull()
    expect(checkLayout(eight, [null, src('B', 1), src('C', 1), src('A', 2), src('B', 2), src('C', 2), src('A', 1), null])).toContain('partida 1')
  })
})
