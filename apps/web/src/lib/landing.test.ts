import { describe, expect, it } from 'vitest'
import { MIN_PROFILES_TO_RESERVE, reservedCardHeights } from './landing'

describe('reservedCardHeights', () => {
  it('não reserva altura com 0 ou 1 perfil', () => {
    expect(reservedCardHeights(0)).toBeNull()
    expect(reservedCardHeights(MIN_PROFILES_TO_RESERVE - 1)).toBeNull()
  })

  it('reserva a partir de 2 perfis, limitando as linhas a 6 e somando "Ver todos" acima disso', () => {
    expect(reservedCardHeights(2)).toEqual({ athlete: 313 + 114, member: 218 + 114 })
    expect(reservedCardHeights(6)).toEqual({ athlete: 313 + 342, member: 218 + 342 })
    expect(reservedCardHeights(18)).toEqual({ athlete: 313 + 342 + 56, member: 218 + 342 + 56 })
  })
})
