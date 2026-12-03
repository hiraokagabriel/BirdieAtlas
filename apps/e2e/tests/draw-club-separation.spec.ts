import { expect, test } from '@playwright/test'
import { api } from '../support/api.js'
import { affiliate, createAthletes, createCategory, createClub, createTournament, listMatches, registerApproved, type Registration } from '../support/factories.js'

// Sorteio separa inscritos do mesmo clube (melhor esforço): chave de 8 com dois clubes de 4 não tem confronto
// do mesmo clube na 1ª rodada; grupos não juntam o mesmo clube quando dá; `separateClubs: false` desliga.

async function twoClubs(drawType: 'single_elimination' | 'group_then_elimination', perClub: number) {
  const tournament = await createTournament({ status: 'registration_open' })
  const category = await createCategory(tournament.id, { drawType })
  const [clubA, clubB] = [await createClub(), await createClub()]
  const athletes = await createAthletes(perClub * 2)
  const clubOf = new Map<string, string>()
  for (const [i, athlete] of athletes.entries()) {
    const club = i < perClub ? clubA : clubB
    await affiliate(athlete.id, club.id)
    clubOf.set(athlete.id, club.id)
  }
  const regs = await registerApproved(category.id, athletes)
  const clubOfReg = new Map(regs.map((r: Registration & { athleteId?: string }, i) => [r.id, clubOf.get(athletes[i]!.id)!]))
  return { category, clubOfReg }
}

test('chave: mesmo clube não se enfrenta na 1ª rodada, em vários sorteios', async () => {
  const { category, clubOfReg } = await twoClubs('single_elimination', 4)
  const first = await api.post<{ draw: { id: string } }>(`/draws/generate/${category.id}`, { mode: 'random' })
  for (let n = 0; n < 5; n++) {
    if (n > 0) await api.post(`/draws/${first.draw.id}/redraw`, { mode: 'random' })
    const firstRound = (await listMatches(first.draw.id)).filter((m) => m.round === 3)
    expect(firstRound).toHaveLength(4)
    for (const m of firstRound) expect(clubOfReg.get(m.registration1Id!)).not.toBe(clubOfReg.get(m.registration2Id!))
  }
})

test('grupos: cada grupo de 4 tem 2 de cada clube', async () => {
  const { category, clubOfReg } = await twoClubs('group_then_elimination', 4)
  const first = await api.post<{ draw: { id: string } }>(`/draws/generate/${category.id}`, { mode: 'random', groupCount: 2, advancePerGroup: 1 })
  const matches = await listMatches(first.draw.id)
  // Na fase de grupos, quem joga contra quem está no mesmo grupo: em grupos de 4 (2+2), cada clube aparece 2 vezes.
  const groupOf = new Map<string, string>()
  const link = new Map<string, string[]>()
  for (const m of matches) {
    if (!m.registration1Id || !m.registration2Id) continue
    link.set(m.registration1Id, [...(link.get(m.registration1Id) ?? []), m.registration2Id])
    link.set(m.registration2Id, [...(link.get(m.registration2Id) ?? []), m.registration1Id])
  }
  let g = 0
  for (const id of link.keys()) {
    if (groupOf.has(id)) continue
    const stack = [id]
    groupOf.set(id, `g${g}`)
    while (stack.length) for (const next of link.get(stack.pop()!) ?? []) if (!groupOf.has(next)) { groupOf.set(next, `g${g}`); stack.push(next) }
    g++
  }
  expect(g).toBe(2)
  for (const group of new Set(groupOf.values())) {
    const members = [...groupOf].filter(([, gr]) => gr === group).map(([id]) => clubOfReg.get(id))
    expect(members.filter((c) => c === members[0])).toHaveLength(2)
  }
})
