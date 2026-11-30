import { expect, test } from '@playwright/test'
import { PROFILE_PATH } from '../support/env.js'
import { expectNoViolations } from '../support/axe.js'
import { api, apiCall } from '../support/api.js'
import { listMatches, prepareTournament, recordResult, type Match } from '../support/factories.js'

// Quadras do torneio e "Chamar partida" pela API: a quadra sugerida é a livre há mais tempo (nunca usada
// primeiro, empate pelo menor número); quadras exclusivas de uma categoria ficam fora das demais.

interface CourtState { courtNumber: number; status: 'free' | 'called' | 'playing'; matchId: string | null; freeSince: string | null }
interface CourtsBody { courtCount: number | null; courts: CourtState[] }
interface ErrorBody { error: string; code?: string }

const ready = (matches: Match[]) =>
  matches.filter((m) => m.status === 'pending' && m.courtNumber === null && m.registration1Id && m.registration2Id)

test('chamar partida usa a quadra livre há mais tempo e recusa sem quadra livre', async () => {
  // 8 atletas: 4 quartas prontas.
  const prepared = await prepareTournament({ athleteCount: 8, name: `Quadras E2E ${Date.now().toString(36)}` })
  const quarters = ready(prepared.matches)
  expect(quarters.length).toBe(4)

  const noCourts = await apiCall<ErrorBody>('POST', `/draws/matches/${quarters[0]!.id}/call`, {})
  expect(noCourts.status).toBe(422)
  expect(noCourts.body.code).toBe('NO_COURTS_CONFIGURED')

  await api.put(`/tournaments/${prepared.tournament.id}`, { courtCount: 2 })

  const first = await api.post<{ courtNumber: number }>(`/draws/matches/${quarters[0]!.id}/call`, {})
  expect(first.courtNumber).toBe(1)
  const second = await api.post<{ courtNumber: number }>(`/draws/matches/${quarters[1]!.id}/call`, {})
  expect(second.courtNumber).toBe(2)

  const full = await apiCall<ErrorBody>('POST', `/draws/matches/${quarters[2]!.id}/call`, {})
  expect(full.status).toBe(409)
  expect(full.body.code).toBe('NO_FREE_COURT')
  const again = await apiCall<ErrorBody>('POST', `/draws/matches/${quarters[0]!.id}/call`, {})
  expect(again.body.code).toBe('MATCH_ALREADY_CALLED')

  const board = await api.get<CourtsBody>(`/tournaments/${prepared.tournament.id}/courts`)
  expect(board.courtCount).toBe(2)
  expect(board.courts.map((c) => [c.courtNumber, c.status, c.matchId])).toEqual([
    [1, 'called', quarters[0]!.id],
    [2, 'called', quarters[1]!.id],
  ])

  // Termina a da quadra 2 e depois a da 1: a 2 está livre há mais tempo.
  await recordResult(quarters[1]!.id)
  await recordResult(quarters[0]!.id)
  const third = await api.post<{ courtNumber: number }>(`/draws/matches/${quarters[2]!.id}/call`, {})
  expect(third.courtNumber).toBe(2)

  // Escolher a quadra: a 1 está livre; a 2 acabou de ser ocupada.
  const busy = await apiCall<ErrorBody>('POST', `/draws/matches/${quarters[3]!.id}/call`, { courtNumber: 2 })
  expect(busy.body.code).toBe('COURT_BUSY')
  const picked = await api.post<{ courtNumber: number }>(`/draws/matches/${quarters[3]!.id}/call`, { courtNumber: 1 })
  expect(picked.courtNumber).toBe(1)

  const after = await listMatches(prepared.draw.id)
  expect(after.find((m) => m.id === quarters[3]!.id)?.courtNumber).toBe(1)
})

test('quadras exclusivas: a categoria só joga nelas e as outras categorias ficam fora delas', async () => {
  const prepared = await prepareTournament({ athleteCount: 4, name: `Exclusivas E2E ${Date.now().toString(36)}` })
  await api.put(`/tournaments/${prepared.tournament.id}`, { courtCount: 3 })
  const semis = ready(prepared.matches)

  await api.patch(`/tournaments/categories/${prepared.category.id}`, { courts: [3] })
  const notAllowed = await apiCall<ErrorBody>('POST', `/draws/matches/${semis[0]!.id}/call`, { courtNumber: 1 })
  expect(notAllowed.status).toBe(422)
  expect(notAllowed.body.code).toBe('COURT_NOT_ALLOWED')
  const called = await api.post<{ courtNumber: number }>(`/draws/matches/${semis[0]!.id}/call`, {})
  expect(called.courtNumber).toBe(3)
  const full = await apiCall<ErrorBody>('POST', `/draws/matches/${semis[1]!.id}/call`, {})
  expect(full.body.code).toBe('NO_FREE_COURT')

  // Desligar a exclusividade devolve as quadras do torneio.
  await api.patch(`/tournaments/categories/${prepared.category.id}`, { courts: null })
  const freed = await api.post<{ courtNumber: number }>(`/draws/matches/${semis[1]!.id}/call`, {})
  expect(freed.courtNumber).toBe(1)
})

test('validação: quadras do torneio e da categoria fora da faixa são recusadas', async () => {
  const prepared = await prepareTournament({ athleteCount: 2, name: `Validação quadras ${Date.now().toString(36)}` })
  expect((await apiCall('PUT', `/tournaments/${prepared.tournament.id}`, { courtCount: 0 })).status).toBe(400)
  expect((await apiCall('PATCH', `/tournaments/categories/${prepared.category.id}`, { courts: [] })).status).toBe(400)
  expect((await apiCall('PATCH', `/tournaments/categories/${prepared.category.id}`, { courts: [1, 1] })).status).toBe(400)
})

interface CategoryRow { id: string; courts: number[] | null }
const categoryCourts = async (tournamentId: string, categoryId: string) =>
  (await api.get<CategoryRow[]>(`/tournaments/${tournamentId}/categories`)).find((c) => c.id === categoryId)?.courts

test('admin define as quadras disponíveis do torneio na aba Configurações', async ({ page }) => {
  const prepared = await prepareTournament({ athleteCount: 2, name: `Quadras UI ${Date.now().toString(36)}` })
  await page.goto(`${PROFILE_PATH}/admin/tournaments/${prepared.tournament.id}`)
  await page.getByRole('tab', { name: 'Configurações' }).click()
  await page.getByLabel('Quadras disponíveis').fill('4')
  await page.getByRole('button', { name: 'Salvar dados' }).click()
  await expect(page.getByRole('button', { name: 'Salvo!' })).toBeVisible()
  expect((await api.get<{ courtCount: number | null }>(`/tournaments/${prepared.tournament.id}`)).courtCount).toBe(4)
})

test('quadras exclusivas da categoria: vem desmarcada, grava as escolhidas e desmarcar volta a null', async ({ page }) => {
  const prepared = await prepareTournament({ athleteCount: 2, name: `Exclusivas UI ${Date.now().toString(36)}` })
  await api.put(`/tournaments/${prepared.tournament.id}`, { courtCount: 3 })
  await page.goto(`${PROFILE_PATH}/admin/tournaments/${prepared.tournament.id}`)
  await page.getByRole('tab', { name: 'Configurações' }).click()

  await page.getByRole('button', { name: `Editar ${prepared.category.name}` }).click()
  const dialog = page.getByRole('dialog', { name: 'Editar categoria' })
  const exclusive = dialog.getByRole('checkbox', { name: /Quadras exclusivas para esta categoria/ })
  await expect(exclusive).not.toBeChecked()
  await exclusive.check()
  await dialog.getByRole('checkbox', { name: 'Quadra 2' }).check()
  await dialog.getByRole('button', { name: 'Salvar categoria' }).click()
  await expect(dialog).toBeHidden()
  expect(await categoryCourts(prepared.tournament.id, prepared.category.id)).toEqual([2])

  await page.getByRole('button', { name: `Editar ${prepared.category.name}` }).click()
  await expect(exclusive).toBeChecked()
  await exclusive.uncheck()
  await dialog.getByRole('button', { name: 'Salvar categoria' }).click()
  await expect(dialog).toBeHidden()
  expect(await categoryCourts(prepared.tournament.id, prepared.category.id)).toBeNull()
})

test('dashboard: chamar partida pelo diálogo, trocando a quadra sugerida', async ({ page }) => {
  const prepared = await prepareTournament({ athleteCount: 4, name: `Painel quadras ${Date.now().toString(36)}` })
  await api.put(`/tournaments/${prepared.tournament.id}`, { courtCount: 2 })
  const semis = ready(prepared.matches)
  const target = semis[0]!
  const nameOf = (regId: string | null) => prepared.registrations.find((r) => r.id === regId)?.athleteName ?? ''

  await page.goto(`${PROFILE_PATH}/admin`)
  const panel = page.getByRole('region', { name: 'Quadras' })
  const selector = panel.getByLabel('Torneio')
  // Só aparece com mais de um torneio em andamento (outros specs deixam torneios abertos).
  await expect(selector.or(panel.getByText(prepared.tournament.name)).first()).toBeVisible()
  if (await selector.isVisible()) await selector.selectOption({ label: prepared.tournament.name })
  await expect(panel.getByText('Fila sem quadra')).toBeVisible()

  const callButton = panel.getByRole('button', { name: new RegExp(`Chamar partida de ${nameOf(target.registration1Id)} contra ${nameOf(target.registration2Id)}`) })
  await callButton.click()
  const dialog = page.getByRole('dialog', { name: 'Chamar partida' })
  await expect(dialog.getByRole('radio', { name: /Quadra 1/ })).toBeChecked()

  await dialog.getByText('Quadra 2', { exact: false }).click()
  await expect(dialog.getByRole('radio', { name: /Quadra 2/ })).toBeChecked()
  await dialog.getByRole('button', { name: 'Chamar partida' }).click()
  await expect(dialog.getByRole('status')).toHaveText(/Partida chamada para a quadra 2/)

  expect((await listMatches(prepared.draw.id)).find((m) => m.id === target.id)?.courtNumber).toBe(2)
  await dialog.getByRole('button', { name: 'Fechar' }).first().click()
  await expect(panel.getByText('Aguardando início')).toBeVisible()
  await expect(panel.getByRole('listitem').filter({ hasText: 'Quadra 2' }).getByText('Chamada')).toBeVisible()
})

test('diálogo Chamar partida passa no axe', async ({ page }) => {
  const prepared = await prepareTournament({ athleteCount: 4, name: `Axe quadras ${Date.now().toString(36)}` })
  await api.put(`/tournaments/${prepared.tournament.id}`, { courtCount: 2 })
  await page.goto(`${PROFILE_PATH}/admin`)
  const panel = page.getByRole('region', { name: 'Quadras' })
  const selector = panel.getByLabel('Torneio')
  await expect(selector.or(panel.getByText(prepared.tournament.name)).first()).toBeVisible()
  if (await selector.isVisible()) await selector.selectOption({ label: prepared.tournament.name })
  await panel.getByRole('button', { name: /^Chamar partida/ }).first().click()
  const dialog = page.getByRole('dialog', { name: 'Chamar partida' })
  await expect(dialog.getByRole('radio', { name: /Quadra 1/ })).toBeChecked()
  await expectNoViolations(page, 'diálogo Chamar partida', { include: '[role="dialog"]' })
})
