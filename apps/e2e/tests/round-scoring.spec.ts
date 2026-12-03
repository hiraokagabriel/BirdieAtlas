import { expect, test } from '@playwright/test'
import { api, apiCall } from '../support/api.js'
import { createAthletes, createTournament, generateDraw, publishDraw, registerApproved, type Category } from '../support/factories.js'

// Pontuação por fase: grupos em set único de 21 e eliminatória na pontuação da categoria (melhor de 3 de 15).

interface PhaseMatch { id: string; round: number; stage: 'group' | 'knockout' | null; status: string; registration1Id: string | null; registration2Id: string | null }

const G21 = { pointsPerSet: 21, setPointCap: 30, setsToWin: 1 }
const R15 = { pointsPerSet: 15, setPointCap: 21, setsToWin: 2 }
const result = (id: string, sets: [number, number][]) =>
  apiCall<{ code?: string }>('POST', `/draws/matches/${id}/result`, { status: 'completed', sets: sets.map(([score1, score2], i) => ({ setNumber: i + 1, score1, score2 })) })

test('grupos em 1 set de 21 e eliminatória em melhor de 3 de 15', async () => {
  const tournament = await createTournament({ status: 'in_progress' })
  const category = await api.post<Category>(`/tournaments/${tournament.id}/categories`, {
    name: 'Simples Masculino', discipline: 'MS', drawType: 'group_then_elimination', scoring: R15, roundScoring: { groups: G21 },
  })
  expect(category).toMatchObject({ roundScoring: { groups: G21 }, pointsPerSet: 15, setsToWin: 2 })
  await registerApproved(category.id, await createAthletes(4, { gender: 'M' }))
  const draw = await generateDraw(category.id, 'random')
  await publishDraw(draw.id)
  const groups = (await api.get<PhaseMatch[]>(`/draws/${draw.id}/matches`)).filter((m) => m.stage === 'group')

  // Grupo: 1 set de 21 vale; set de 15 (regra da eliminatória) e dois sets não valem.
  expect((await result(groups[0]!.id, [[15, 10]])).status).toBe(422)
  expect((await result(groups[0]!.id, [[21, 15], [21, 10]])).status).toBe(422)
  expect((await result(groups[0]!.id, [[21, 15]])).status).toBe(200)
  for (const m of groups.slice(1)) expect((await result(m.id, [[21, 12]])).status).toBe(200)

  await api.post(`/draws/${draw.id}/knockout`, {})
  const final = (await api.get<PhaseMatch[]>(`/draws/${draw.id}/matches`)).find((m) => m.stage === 'knockout')!
  // Eliminatória segue a categoria: set único de 21 não fecha a partida; 2 sets de 15 sim.
  expect((await result(final.id, [[21, 15]])).status).toBe(422)
  expect((await result(final.id, [[15, 10], [15, 9]])).status).toBe(200)
})

test('pontuação por fase: chave inválida é recusada', async () => {
  const tournament = await createTournament({ status: 'in_progress' })
  const bad = await apiCall('POST', `/tournaments/${tournament.id}/categories`, { name: 'X', discipline: 'MS', roundScoring: { final: G21 } })
  expect(bad.status).toBe(400)
})
