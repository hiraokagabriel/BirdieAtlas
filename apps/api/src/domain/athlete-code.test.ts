import { describe, expect, it } from 'vitest'
import { candidateCodes, generateAthleteCode, pickFreeCodes } from './athlete-code.js'

describe('generateAthleteCode', () => {
  it('chama randomInt(100000, 1000000) e devolve o valor', () => {
    const calls: Array<[number, number]> = []
    const code = generateAthleteCode((min, max) => {
      calls.push([min, max])
      return 424242
    })
    expect(code).toBe(424242)
    expect(calls).toEqual([[100000, 1000000]])
  })

  it('com o randomInt real, 1000 amostras ficam em [100000, 999999]', () => {
    for (let i = 0; i < 1000; i++) {
      const c = generateAthleteCode()
      expect(Number.isInteger(c)).toBe(true)
      expect(c).toBeGreaterThanOrEqual(100000)
      expect(c).toBeLessThanOrEqual(999999)
    }
  })
})

describe('candidateCodes', () => {
  it('devolve count códigos distintos', () => {
    const out = candidateCodes(50)
    expect(out).toHaveLength(50)
    expect(new Set(out).size).toBe(50)
  })

  it('count 0 devolve vazio', () => {
    expect(candidateCodes(0)).toEqual([])
  })

  it('ainda devolve distintos quando o gerador repete valores', () => {
    const seq = [111111, 111111, 222222, 222222, 111111, 333333]
    let i = 0
    const fake = () => seq[i++ % seq.length]!
    expect(candidateCodes(3, fake)).toEqual([111111, 222222, 333333])
  })
})

describe('pickFreeCodes', () => {
  it('devolve os livres na ordem, até count', () => {
    expect(pickFreeCodes([5, 6, 7, 8, 9], new Set([6, 8]), 2)).toEqual([5, 7])
  })

  it('devolve menos que count se faltarem livres', () => {
    expect(pickFreeCodes([1, 2, 3], new Set([2]), 5)).toEqual([1, 3])
  })

  it('vazio quando todos estão ocupados ou count é 0', () => {
    expect(pickFreeCodes([1, 2], new Set([1, 2]), 2)).toEqual([])
    expect(pickFreeCodes([1, 2], new Set(), 0)).toEqual([])
  })
})
