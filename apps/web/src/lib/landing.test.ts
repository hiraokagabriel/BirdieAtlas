import { describe, expect, it } from 'vitest'
import { parseLandingChoice } from './landing'

describe('parseLandingChoice', () => {
  it('aceita só os valores conhecidos', () => {
    expect(parseLandingChoice('athlete')).toBe('athlete')
    expect(parseLandingChoice('member')).toBe('member')
    expect(parseLandingChoice('outro')).toBeNull()
    expect(parseLandingChoice(null)).toBeNull()
  })
})
