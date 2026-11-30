import { describe, expect, it } from 'vitest'
import { slugify } from './slugify'

describe('slugify', () => {
  it('tira acentos e troca espaços por hífen', () => {
    expect(slugify('Federação Paulista de Badminton')).toBe('federacao-paulista-de-badminton')
  })

  it('não deixa hífen nas pontas, nem depois do corte em 40', () => {
    expect(slugify('  --Clube! ')).toBe('clube')
    expect(slugify(`${'a'.repeat(39)} b`)).toBe('a'.repeat(39))
    expect(slugify('x'.repeat(50))).toHaveLength(40)
  })
})
