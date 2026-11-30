import { describe, expect, it } from 'vitest'
import { wouldCreateCycle } from './tenant-links.js'

const link = (parentTenantId: string, childTenantId: string) => ({ parentTenantId, childTenantId })

describe('wouldCreateCycle', () => {
  it('o próprio perfil é ciclo (A→A)', () => {
    expect(wouldCreateCycle([], 'A', 'A')).toBe(true)
  })

  it('inverso de vínculo existente é ciclo (A→B, propor B→A)', () => {
    expect(wouldCreateCycle([link('A', 'B')], 'B', 'A')).toBe(true)
  })

  it('ciclo indireto é ciclo (A→B→C, propor C→A)', () => {
    expect(wouldCreateCycle([link('A', 'B'), link('B', 'C')], 'C', 'A')).toBe(true)
  })

  it('sem vínculos, par distinto não é ciclo', () => {
    expect(wouldCreateCycle([], 'A', 'B')).toBe(false)
  })

  it('dois filhos do mesmo pai não é ciclo (A→B, propor A→C)', () => {
    expect(wouldCreateCycle([link('A', 'B')], 'A', 'C')).toBe(false)
  })

  it('dois pais para o mesmo filho não é ciclo (A→B, propor C→B)', () => {
    expect(wouldCreateCycle([link('A', 'B')], 'C', 'B')).toBe(false)
  })

  it('perfil pai e filho ao mesmo tempo não é ciclo (A→B, propor B→C)', () => {
    expect(wouldCreateCycle([link('A', 'B')], 'B', 'C')).toBe(false)
  })

  it('losango não é ciclo (A→B, A→C, B→D, propor C→D)', () => {
    expect(wouldCreateCycle([link('A', 'B'), link('A', 'C'), link('B', 'D')], 'C', 'D')).toBe(false)
  })
})
