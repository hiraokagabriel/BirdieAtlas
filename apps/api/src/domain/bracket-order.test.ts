import { describe, expect, it } from 'vitest'
import { compareCategoriesForPublication, isCompleteCategoryOrder } from './bracket-order.js'

describe('compareCategoriesForPublication', () => {
  it('ordena por disciplina (SM, SF, DM, DF, DX) e depois pelo nome, com números naturais', () => {
    const cats = [
      { discipline: 'XD', name: 'Duplas Mistas A' },
      { discipline: 'WS', name: 'Simples Feminino A' },
      { discipline: 'MS', name: 'Simples Masculino Sub 11' },
      { discipline: 'MS', name: 'Simples Masculino Sub 9' },
      { discipline: 'MD', name: 'Duplas Masculinas A' },
    ]
    expect([...cats].sort(compareCategoriesForPublication).map((c) => c.name)).toEqual([
      'Simples Masculino Sub 9', 'Simples Masculino Sub 11', 'Simples Feminino A', 'Duplas Masculinas A', 'Duplas Mistas A',
    ])
  })

  it('dentro da disciplina, a ordem do admin (sortOrder) vence o nome', () => {
    const cats = [
      { discipline: 'MS', name: 'Simples Masculino A', sortOrder: 2 },
      { discipline: 'WS', name: 'Simples Feminino Sub 11', sortOrder: 0 },
      { discipline: 'MS', name: 'Simples Masculino Sub 11', sortOrder: 0 },
    ]
    expect([...cats].sort(compareCategoriesForPublication).map((c) => c.name)).toEqual([
      'Simples Masculino Sub 11', 'Simples Masculino A', 'Simples Feminino Sub 11',
    ])
  })
})

describe('isCompleteCategoryOrder', () => {
  it('aceita só a lista com cada categoria ativa uma vez', () => {
    expect(isCompleteCategoryOrder(['a', 'b'], ['b', 'a'])).toBe(true)
    expect(isCompleteCategoryOrder(['a', 'b'], ['a'])).toBe(false)
    expect(isCompleteCategoryOrder(['a', 'b'], ['a', 'a'])).toBe(false)
    expect(isCompleteCategoryOrder(['a', 'b'], ['a', 'b', 'c'])).toBe(false)
    expect(isCompleteCategoryOrder(['a', 'b'], ['a', 'c'])).toBe(false)
  })
})
