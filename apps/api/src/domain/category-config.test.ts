import { describe, expect, it } from 'vitest'
import { categoryChangeBlock, qualifierDemandOf } from './category-config.js'

const fresh = { hasDraw: false, hasPlayedMatch: false, activeRegistrations: 0, isQualifierSource: false, qualifierDemand: 0 }

describe('categoryChangeBlock', () => {
  it('categoria nova muda tudo e pode ser excluída', () => {
    expect(categoryChangeBlock(fresh, { drawType: true, scoring: true, maxEntries: 8 })).toBeNull()
    expect(categoryChangeBlock(fresh, { delete: true })).toBeNull()
  })

  it('formato trava com chave; pontuação só com resultado', () => {
    const drawn = { ...fresh, hasDraw: true, activeRegistrations: 8 }
    expect(categoryChangeBlock(drawn, { drawType: true })?.code).toBe('CATEGORY_HAS_DRAW')
    expect(categoryChangeBlock(drawn, { scoring: true })).toBeNull()
    expect(categoryChangeBlock({ ...drawn, hasPlayedMatch: true }, { scoring: true })?.code).toBe('CATEGORY_HAS_RESULTS')
  })

  it('excluir exige sem chave e sem inscrições', () => {
    expect(categoryChangeBlock({ ...fresh, hasDraw: true }, { delete: true })?.code).toBe('CATEGORY_HAS_DRAW')
    expect(categoryChangeBlock({ ...fresh, activeRegistrations: 2 }, { delete: true })?.code).toBe('CATEGORY_HAS_REGISTRATIONS')
  })

  it('categoria que é origem de vagas não pode ser excluída', () => {
    expect(categoryChangeBlock({ ...fresh, isQualifierSource: true, qualifierDemand: 2 }, { delete: true })?.code).toBe('CATEGORY_IS_QUALIFIER_SOURCE')
  })

  it('formato da origem que não comporta a demanda de vagas é bloqueado', () => {
    const origin = { ...fresh, isQualifierSource: true, qualifierDemand: 4 }
    expect(categoryChangeBlock(origin, { drawType: true, newDrawType: 'single_elimination' })?.code).toBe('QUALIFIER_COUNT_TOO_HIGH')
    expect(categoryChangeBlock(origin, { drawType: true, newDrawType: 'group_then_elimination' })?.code).toBe('QUALIFIER_COUNT_TOO_HIGH')
  })

  it('formato da origem que comporta a demanda passa', () => {
    expect(categoryChangeBlock({ ...fresh, isQualifierSource: true, qualifierDemand: 4 }, { drawType: true, newDrawType: 'double_elimination' })).toBeNull()
    expect(categoryChangeBlock({ ...fresh, isQualifierSource: true, qualifierDemand: 8 }, { drawType: true, newDrawType: 'round_robin' })).toBeNull()
    expect(categoryChangeBlock({ ...fresh, isQualifierSource: true, qualifierDemand: 2 }, { drawType: true, newDrawType: 'single_elimination' })).toBeNull()
  })

  it('categoria que não é origem troca de formato livremente', () => {
    expect(categoryChangeBlock(fresh, { drawType: true, newDrawType: 'single_elimination' })).toBeNull()
  })

  it('limite não fica abaixo das inscrições; null remove o limite', () => {
    const s = { ...fresh, activeRegistrations: 6 }
    expect(categoryChangeBlock(s, { maxEntries: 4 })?.code).toBe('MAX_ENTRIES_BELOW_REGISTRATIONS')
    expect(categoryChangeBlock(s, { maxEntries: 6 })).toBeNull()
    expect(categoryChangeBlock(s, { maxEntries: null })).toBeNull()
  })
})

describe('qualifierDemandOf', () => {
  it('sem categorias que reservam vagas nesta: zero', () => {
    expect(qualifierDemandOf([])).toBe(0)
    expect(qualifierDemandOf([null])).toBe(0)
  })

  it('duas categorias reservando colocados 1..2 pedem 2 (sobrepõem), não 4', () => {
    expect(qualifierDemandOf([2, 2])).toBe(2)
    expect(qualifierDemandOf([1, 3, 2])).toBe(3)
  })
})
