import { expect, test } from '@playwright/test'
import { PROFILE_PATH } from '../support/env.js'
import { api } from '../support/api.js'
import { expectNoViolations } from '../support/axe.js'
import { finalizeTournament, playWholeDraw, prepareTournament, recordResult } from '../support/factories.js'

// Padrão BWF: chave de 4 a 8 inscritos tem disputa de 3º lugar (vencedor 3º, perdedor 4º); de 9 em diante,
// os dois semifinalistas derrotados ficam empatados em 3º. Menos de 4 não tem semifinal completa.

interface M {
  id: string
  round: number
  stage: string | null
  roundLabel: string | null
  status: string
  registration1Id: string | null
  registration2Id: string | null
  loserNextMatchId: string | null
}
const matchesOf = (drawId: string) => api.get<M[]>(`/draws/${drawId}/matches`)
const bronzeOf = (ms: M[]) => ms.filter((m) => m.stage === 'third_place')

for (const [count, expected] of [[3, 0], [4, 1], [5, 1], [8, 1], [9, 0]] as const) {
  test(`${count} inscritos: ${expected ? 'tem' : 'não tem'} disputa de 3º lugar`, async () => {
    const p = await prepareTournament({ athleteCount: count, status: 'in_progress' })
    const ms = await matchesOf(p.draw.id)
    expect(bronzeOf(ms)).toHaveLength(expected)
    if (expected) {
      const [bronze] = bronzeOf(ms)
      expect(bronze).toMatchObject({ round: 1, roundLabel: 'Disputa de 3º lugar', status: 'pending', registration1Id: null, registration2Id: null })
      // As duas semifinais mandam o perdedor para a disputa; a final continua única.
      expect(ms.filter((m) => m.loserNextMatchId === bronze!.id)).toHaveLength(2)
      expect(ms.filter((m) => m.round === 1 && m.stage !== 'third_place')).toHaveLength(1)
    }
  })
}

test('perdedores das semifinais caem na disputa e ela decide 3º e 4º no encerramento', async () => {
  const p = await prepareTournament({ athleteCount: 4, status: 'in_progress' })
  const before = await matchesOf(p.draw.id)
  const semis = before.filter((m) => m.round === 2)
  for (const s of semis) await recordResult(s.id) // lado 1 vence
  const afterSemis = await matchesOf(p.draw.id)
  const bronze = bronzeOf(afterSemis)[0]!
  expect([bronze.registration1Id, bronze.registration2Id].sort()).toEqual(semis.map((s) => s.registration2Id).sort())

  // O lado 1 vence todas as partidas prontas, a disputa e a final incluídas.
  await playWholeDraw(p.draw.id, 1)
  const done = await matchesOf(p.draw.id)
  expect(done.every((m) => m.status === 'completed')).toBe(true)
  const report = await finalizeTournament(p.tournament.id)
  const placements = report.report[0]!.podium.map((x) => x.placement)
  expect(placements).toEqual(expect.arrayContaining([1, 2, 3]))
})

test('a chave mostra a disputa de 3º lugar abaixo da árvore, sem acessibilidade quebrada', async ({ page }) => {
  const p = await prepareTournament({ athleteCount: 4, status: 'in_progress' })
  await page.goto(`${PROFILE_PATH}/admin/tournaments/${p.tournament.id}`)
  await page.getByRole('tab', { name: 'Chaveamento' }).click()
  await expect(page.getByRole('heading', { name: 'Disputa de 3º lugar' })).toBeVisible()
  // A final segue como a última coluna da árvore, com o título dela.
  await expect(page.getByRole('region', { name: 'Final', exact: true })).toBeVisible()
  await expectNoViolations(page, 'chaveamento com disputa de 3º lugar')
})
