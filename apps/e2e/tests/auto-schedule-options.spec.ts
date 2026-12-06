import { expect, test } from '@playwright/test'
import { PROFILE_PATH } from '../support/env.js'
import { expectNoViolations } from '../support/axe.js'
import { api } from '../support/api.js'
import { createAthletes, createCategory, createTournament, generateDraw, registerApproved, type Category } from '../support/factories.js'

// Agenda por fase: duração estimada pela pontuação da fase (grupos 1 set de 21 = 25 min, eliminatória melhor de 3
// de 15 = 50 min), duração manual por fase, pausa, filtro por fase e categoria, quadras exclusivas da categoria.

interface Plan {
  summary: { planned: number; unscheduled: number }
  assignments: { matchId: string; categoryId: string; courtNumber: number; scheduledAt: string; roundLabel: string }[]
}

const G21 = { pointsPerSet: 21, setPointCap: 30, setsToWin: 1 }
const R15 = { pointsPerSet: 15, setPointCap: 21, setsToWin: 2 }
const START = '2026-10-24T11:00:00-03:00'
const base = { courts: 1, startAt: START, matchMinutes: 40, restMinutes: 0, dryRun: true }
const plan = (tournamentId: string, extra: Record<string, unknown> = {}) => api.post<Plan>(`/tournaments/${tournamentId}/schedule/auto`, { ...base, ...extra })
const gaps = (p: Plan) => p.assignments.map((a) => new Date(a.scheduledAt).getTime()).sort((a, b) => a - b).map((t, i, all) => (i ? (t - all[i - 1]!) / 60000 : 0)).slice(1)

async function setup() {
  const tournament = await createTournament({ status: 'in_progress' })
  const groups = await api.post<Category>(`/tournaments/${tournament.id}/categories`, {
    name: 'Grupos', discipline: 'MS', drawType: 'group_then_elimination', scoring: R15, roundScoring: { groups: G21 },
  })
  await registerApproved(groups.id, await createAthletes(4, { gender: 'M' }))
  await api.post(`/draws/generate/${groups.id}`, { mode: 'random', groupCount: 1, advancePerGroup: 2 })
  const other = await createCategory(tournament.id, { name: 'Outra', discipline: 'WS' })
  await registerApproved(other.id, await createAthletes(4, { gender: 'F' }))
  await generateDraw(other.id, 'random')
  return { tournament, groups, other }
}

test('duração estimada pela pontuação da fase, manual por fase e padrão', async () => {
  const { tournament, groups } = await setup()
  const only = { categoryIds: [groups.id], phase: 'groups' }
  // 4 inscritos = 1 grupo de 4 = 6 partidas, numa quadra só: uma depois da outra.
  const estimated = await plan(tournament.id, { ...only, estimateByScoring: true })
  expect(estimated.assignments).toHaveLength(6)
  expect(gaps(estimated)).toEqual([25, 25, 25, 25, 25])
  expect(gaps(await plan(tournament.id, { ...only, estimateByScoring: true, phaseMinutes: { groups: 30 } }))).toEqual([30, 30, 30, 30, 30])
  expect(gaps(await plan(tournament.id, only))).toEqual([40, 40, 40, 40, 40])
})

test('duração própria de semifinal e final (a final vale para o 3º lugar), o resto usa a duração da partida', async () => {
  const { tournament, other } = await setup()
  const only = { categoryIds: [other.id], phase: 'knockout' }
  // 4 inscritos: 2 semifinais, final e 3º lugar, numa quadra só.
  expect(gaps(await plan(tournament.id, { ...only, phaseMinutes: { semifinal: 20, final: 30 } }))).toEqual([20, 20, 30])
  expect(gaps(await plan(tournament.id, { ...only, phaseMinutes: { knockout: 25, final: 30 } }))).toEqual([25, 25, 30])
  expect(gaps(await plan(tournament.id, only))).toEqual([40, 40, 40])
})

test('aplicar grava a quadra prevista (plannedCourt) sem chamar a partida', async () => {
  const { tournament, other } = await setup()
  await api.post(`/tournaments/${tournament.id}/schedule/auto`, { ...base, courts: 2, categoryIds: [other.id], dryRun: false })
  const [draw] = await api.get<{ id: string }[]>(`/tournaments/categories/${other.id}/draws`)
  const list = await api.get<{ scheduledAt: string | null; courtNumber: number | null; plannedCourt: number | null }[]>(`/draws/${draw!.id}/matches`)
  const scheduled = list.filter((m) => m.scheduledAt)
  expect(scheduled.length).toBeGreaterThan(0)
  expect(scheduled.every((m) => m.courtNumber === null && (m.plannedCourt === 1 || m.plannedCourt === 2))).toBe(true)
})

test('pausa: nenhuma partida atravessa o almoço', async () => {
  const { tournament, groups } = await setup()
  const p = await plan(tournament.id, { categoryIds: [groups.id], phase: 'groups', estimateByScoring: true, breaks: [{ start: '11:40', end: '13:00' }] })
  const starts = p.assignments.map((a) => new Date(a.scheduledAt).toISOString().slice(11, 16)).sort()
  // Horário local (-03:00): 11:00; a 2ª (11:25-11:50) atravessaria a pausa das 11:40 e vai para 13:00; depois 13:25...
  expect(starts.slice(0, 3)).toEqual(['14:00', '16:00', '16:25'])
  expect(starts).toHaveLength(6)
})

test('filtros por fase e categoria; quadras exclusivas da categoria', async () => {
  const { tournament, groups, other } = await setup()
  // Eliminatória (1 final) entra no plano com horário previsto; a fase de grupos fica de fora.
  const knockoutOnly = await plan(tournament.id, { phase: 'knockout', categoryIds: [groups.id] })
  expect(knockoutOnly.summary.planned).toBe(1)
  const onlyOther = await plan(tournament.id, { categoryIds: [other.id], courts: 2 })
  expect(onlyOther.assignments.every((a) => a.categoryId === other.id)).toBe(true)
  expect(onlyOther.summary.planned).toBeGreaterThan(0)

  await api.patch(`/tournaments/categories/${groups.id}`, { courts: [2] })
  const reserved = await plan(tournament.id, { courts: 2 })
  expect(reserved.assignments.filter((a) => a.categoryId === groups.id).every((a) => a.courtNumber === 2)).toBe(true)
  expect(reserved.assignments.filter((a) => a.categoryId === other.id).every((a) => a.courtNumber === 1)).toBe(true)
})

test('API recusa pausa invertida e fase desconhecida', async () => {
  const { tournament } = await setup()
  await expect(plan(tournament.id, { breaks: [{ start: '13:00', end: '12:00' }] })).rejects.toThrow()
  await expect(plan(tournament.id, { phase: 'finais' })).rejects.toThrow()
})

test('modo avançado: início por rodada e por categoria vale como horário mínimo', async () => {
  const { tournament, groups, other } = await setup()
  // Grupo de 4: 3 rodadas de grupos (ordem 1 a 3) + a final da eliminatória (ordem 4). A outra categoria não é afetada.
  const p = await plan(tournament.id, {
    estimateByScoring: false,
    courts: 2,
    roundStarts: { [groups.id]: ['11:00', '13:00', null, '18:00'] },
  })
  const local = (iso: string) => new Date(new Date(iso).getTime() - 3 * 3_600_000).toISOString().slice(11, 16)
  const mine = p.assignments.filter((a) => a.categoryId === groups.id)
  const round = (label: string) => mine.filter((a) => a.roundLabel.endsWith(label)).map((a) => local(a.scheduledAt))
  expect(round('Rodada 1').every((t) => t >= '11:00')).toBe(true)
  expect(round('Rodada 2').length).toBeGreaterThan(0)
  expect(round('Rodada 2').every((t) => t >= '13:00')).toBe(true)
  expect(mine.filter((a) => a.roundLabel === 'Final').map((a) => local(a.scheduledAt)).every((t) => t >= '18:00')).toBe(true)
  // A categoria sem roundStarts continua sendo agendada.
  expect(p.assignments.some((a) => a.categoryId === other.id)).toBe(true)
  // Formato inválido é recusado.
  await expect(plan(tournament.id, { roundStarts: { [groups.id]: ['9h'] } })).rejects.toThrow()
})

test('modo avançado na agenda: uma linha por rodada e sem violações de acessibilidade', async ({ page }) => {
  const { tournament } = await setup()
  await page.goto(`${PROFILE_PATH}/admin/tournaments/${tournament.id}`)
  await page.getByRole('tab', { name: 'Agenda', exact: true }).click()
  await page.getByRole('button', { name: 'Gerar agenda automática' }).click()
  const dialog = page.getByRole('dialog', { name: /Gerar agenda automática/ })
  await dialog.getByLabel(/Modo avançado/).check()
  await expect(dialog.getByLabel(/^Rodada 1 · /).first()).toBeVisible()
  await expect(dialog.getByLabel(/^Rodada 4 · Final$/)).toBeVisible()
  await expectNoViolations(page, 'agenda automática, modo avançado')
})
