import { describe, expect, it } from 'vitest'
import { copySlug, orderCategories, remapSnapshot, reviveDates, snapshotCounts, type TournamentSnapshot } from './tournament-snapshot.js'

const snapshot: TournamentSnapshot = {
  version: 1,
  takenAt: '2026-12-08T10:00:00.000Z',
  tournament: {},
  categories: [{ id: 'c2', qualifierSourceCategoryId: 'c1' }, { id: 'c1', qualifierSourceCategoryId: null }],
  registrations: [{ id: 'r1', categoryId: 'c1', athleteId: 'a1' }],
  draws: [{ id: 'd1', categoryId: 'c1' }],
  matches: [
    { id: 'm1', drawId: 'd1', registration1Id: 'r1', registration2Id: null, nextMatchId: 'm2', loserNextMatchId: null },
    { id: 'm2', drawId: 'd1', registration1Id: null, registration2Id: null, nextMatchId: null, loserNextMatchId: null },
  ],
  results: [{ id: 's1', matchId: 'm1', score1: 21, score2: 10 }],
}

describe('remapSnapshot', () => {
  it('dá ids novos e acerta as referências, sem mexer em atletas', () => {
    let n = 0
    const out = remapSnapshot(snapshot, () => `n${++n}`)
    const all = [...out.categories, ...out.registrations, ...out.draws, ...out.matches, ...out.results].map((r) => r.id)
    expect(new Set(all).size).toBe(all.length)
    expect(all.every((id) => /^n\d+$/.test(id))).toBe(true)
    const m1 = out.matches.find((m) => m['nextMatchId'] === out.ids.get('m2'))!
    expect(m1['drawId']).toBe(out.ids.get('d1'))
    expect(m1['registration1Id']).toBe(out.ids.get('r1'))
    expect(out.registrations[0]!['athleteId']).toBe('a1')
    expect(out.results[0]!['matchId']).toBe(out.ids.get('m1'))
    expect(out.categories.find((c) => c.id === out.ids.get('c2'))!['qualifierSourceCategoryId']).toBe(out.ids.get('c1'))
  })
})

describe('orderCategories', () => {
  it('põe a categoria de origem antes da que depende dela', () => {
    expect(orderCategories(snapshot.categories).map((c) => c.id)).toEqual(['c1', 'c2'])
  })
})

describe('reviveDates e copySlug', () => {
  it('volta as colunas ...At para Date', () => {
    const row = reviveDates({ id: 'x', scheduledAt: '2026-12-10T14:00:00.000Z', name: 'Ana', deletedAt: null })
    expect(row.scheduledAt).toBeInstanceOf(Date)
    expect(row.name).toBe('Ana')
    expect(row.deletedAt).toBeNull()
  })

  it('slug da cópia não repete', () => {
    expect(copySlug('open', new Set())).toBe('open-copia')
    expect(copySlug('open', new Set(['open-copia', 'open-copia-2']))).toBe('open-copia-3')
  })

  it('conta o conteúdo', () => {
    expect(snapshotCounts(snapshot)).toEqual({ categories: 2, registrations: 1, matches: 2, results: 1 })
  })
})
