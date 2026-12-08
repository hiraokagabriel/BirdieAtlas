import { describe, expect, it } from 'vitest'
import { DEFAULT_FILTERS, activeFilterCount, athletesQuery, bulkSummary } from './athlete-admin'

describe('athletesQuery', () => {
  it('só página e tamanho no padrão', () => {
    expect(athletesQuery(DEFAULT_FILTERS).toString()).toBe('page=1&pageSize=25')
  })
  it('traduz cada filtro', () => {
    const q = athletesQuery({ ...DEFAULT_FILTERS, page: 2, search: ' ana ', gender: 'F', status: 'inactive', clubId: 'none', missingBirthYear: true, sort: 'recent', deleted: true })
    expect(Object.fromEntries(q)).toEqual({
      page: '2', pageSize: '25', search: 'ana', gender: 'F', active: 'false', clubId: 'none', missing: 'birthYear', sort: 'recent', deleted: 'true',
    })
  })
})

describe('activeFilterCount', () => {
  it('conta filtros fora da busca', () => {
    expect(activeFilterCount({ ...DEFAULT_FILTERS, search: 'x' })).toBe(0)
    expect(activeFilterCount({ ...DEFAULT_FILTERS, gender: 'M', clubId: 'c1' })).toBe(2)
  })
})

describe('bulkSummary', () => {
  const fail = { id: 'x', name: 'X', code: 'ATHLETE_IN_USE', error: 'em uso' }
  it('singular, plural e falhas', () => {
    expect(bulkSummary('delete', { done: ['a'], failed: [] })).toBe('1 atleta excluído.')
    expect(bulkSummary('deactivate', { done: ['a', 'b'], failed: [fail] })).toBe('2 atletas desativados; 1 não pôde ser alterado.')
    expect(bulkSummary('delete', { done: [], failed: [fail, fail] })).toBe('Nenhum atleta alterado; 2 não puderam ser alterados.')
  })
})
