import { describe, expect, it } from 'vitest'
import { isEstimatedTime } from './estimated-time'

const base = { kind: 'upcoming', opponentKnown: true, scheduledAt: '2027-01-15T16:10:00.000Z' }

describe('isEstimatedTime', () => {
  it('horário com adversário ainda indefinido é previsão', () => {
    expect(isEstimatedTime({ ...base, opponentKnown: false })).toBe(true)
  })

  it('horário com adversário definido não é previsão', () => {
    expect(isEstimatedTime(base)).toBe(false)
  })

  it('sem horário não há o que estimar', () => {
    expect(isEstimatedTime({ ...base, opponentKnown: false, scheduledAt: null })).toBe(false)
  })

  it('bye e folga não são previsão', () => {
    expect(isEstimatedTime({ ...base, kind: 'bye', opponentKnown: false })).toBe(false)
    expect(isEstimatedTime({ ...base, kind: 'rest', opponentKnown: false })).toBe(false)
  })
})
