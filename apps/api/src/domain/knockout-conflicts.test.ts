import { describe, expect, it } from 'vitest'
import { scheduleConflicts } from './knockout-conflicts.js'

const T = Date.UTC(2026, 11, 10, 14, 0)
const at = new Date(T).toISOString()
const e = (position: number, scheduledAt: number, courtNumber: number | null = null, sourceGroups: string[] = []) =>
  ({ id: `e${position}`, position, scheduledAt, courtNumber, sourceGroups })

describe('scheduleConflicts', () => {
  it('sem conflito', () => {
    expect(scheduleConflicts([e(1, T, 1), e(2, T + 3_600_000, 1)], [], 2)).toEqual([])
  })

  it('mais partidas que quadras no mesmo horário', () => {
    const others = [{ id: 'g1', scheduledAt: T, courtNumber: 1 }]
    expect(scheduleConflicts([e(1, T), e(2, T)], others, 2)).toEqual([{ kind: 'courts', at, positions: [1, 2], count: 3, limit: 2 }])
  })

  it('sem quadras configuradas não avisa por contagem', () => {
    expect(scheduleConflicts([e(1, T), e(2, T)], [], null)).toEqual([])
  })

  it('mesma quadra no mesmo horário', () => {
    expect(scheduleConflicts([e(1, T, 3)], [{ id: 'x', scheduledAt: T, courtNumber: 3 }], 4)).toEqual([{ kind: 'court', at, positions: [1], court: 3 }])
  })

  it('vaga de um grupo com jogo desse grupo no mesmo horário', () => {
    const others = [{ id: 'g', scheduledAt: T, courtNumber: null, groupKey: 'A' }]
    expect(scheduleConflicts([e(1, T, null, ['A', 'B']), e(2, T, null, ['C'])], others, null)).toEqual([{ kind: 'group', at, positions: [1], groupKey: 'A' }])
  })
})
