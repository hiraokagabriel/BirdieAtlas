import { expect, test, type Page } from '@playwright/test'
import { PROFILE_PATH } from '../support/env.js'
import { expectNoViolations } from '../support/axe.js'
import {
  createAthlete, createAthletes, createCategory, createTournament, generateDraw, listMatches, publishDraw,
  prepareTournament, registerApproved, scheduleMatch, uniqueTag, type Tournament,
} from '../support/factories.js'

// Filtros da aba Agenda (busca, disciplina, horário, contador, URL, conflito). Regra pura em
// apps/web/src/lib/schedule-filters.ts. Horários em America/Sao_Paulo (o mesmo fuso do navegador do E2E).
//
// Dados: SM A (4 atletas: 2 semifinais, final e disputa de 3º lugar), SM B (José e outro: 1 partida) e SF (2 atletas: 1 partida).
// José joga a semifinal do SM A às 10:00 e o SM B às 10:15: conflito. Total: 6 partidas.

const DAY = '2098-03-10'
const at = (hm: string) => `${DAY}T${hm}:00-03:00`

let tournament: Tournament
const jose = `José Ávila ${uniqueTag()}`

test.beforeAll(async () => {
  tournament = await createTournament({ status: 'in_progress', name: `Filtros Agenda ${uniqueTag()}` })
  const catA = await createCategory(tournament.id, { name: 'SM A', discipline: 'MS' })
  const catB = await createCategory(tournament.id, { name: 'SM B', discipline: 'MS' })
  const catF = await createCategory(tournament.id, { name: 'SF Unica', discipline: 'WS' })

  const joseAthlete = await createAthlete({ name: jose, gender: 'M' })
  const others = await createAthletes(4, { gender: 'M', prefix: 'Rival' })
  const women = await createAthletes(2, { gender: 'F', prefix: 'Atleta F' })

  const regsA = await registerApproved(catA.id, [joseAthlete, others[0]!, others[1]!, others[2]!])
  await registerApproved(catB.id, [joseAthlete, others[3]!])
  await registerApproved(catF.id, women)

  const drawA = await generateDraw(catA.id)
  const drawB = await generateDraw(catB.id)
  const drawF = await generateDraw(catF.id)
  for (const d of [drawA, drawB, drawF]) await publishDraw(d.id)

  const joseRegId = regsA[0]!.id
  const matchesA = await listMatches(drawA.id)
  const firstRound = Math.max(...matchesA.map((m) => m.round))
  const semis = matchesA.filter((m) => m.round === firstRound)
  const joseSemi = semis.find((m) => m.registration1Id === joseRegId || m.registration2Id === joseRegId)!
  const otherSemi = semis.find((m) => m.id !== joseSemi.id)!
  const final = matchesA.find((m) => m.round === 1)!

  await scheduleMatch(joseSemi.id, null, at('10:00'))
  await scheduleMatch(otherSemi.id, null, at('11:00'))
  await scheduleMatch(final.id, null, at('16:00'))
  await scheduleMatch((await listMatches(drawB.id))[0]!.id, null, at('10:15'))
  await scheduleMatch((await listMatches(drawF.id))[0]!.id, null, at('14:00'))
})

async function openAgenda(page: Page, query = ''): Promise<void> {
  await page.goto(`${PROFILE_PATH}/admin/tournaments/${tournament.id}${query}`)
  await page.getByRole('tab', { name: 'Agenda', exact: true }).click()
  await expect(page.getByText('6 de 6 partidas')).toBeVisible()
}

const rows = (page: Page) => page.getByRole('button', { name: /^Agendar partida:/ })

test('a busca por nome ignora acentos e caixa', async ({ page }) => {
  await openAgenda(page)
  await page.getByRole('searchbox', { name: 'Buscar atleta' }).fill(jose.slice(0, jose.indexOf(' Ávila') + 6).normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase())
  await expect(page.getByText('2 de 6 partidas')).toBeVisible()
  await expect(rows(page)).toHaveCount(2)
  await expect(page.getByRole('button', { name: /^Agendar partida:.*José Ávila/ })).toHaveCount(2)
})

test('o botão de disciplina filtra as partidas', async ({ page }) => {
  await openAgenda(page)
  const sf = page.getByRole('button', { name: 'Simples feminino', exact: true })
  await sf.click()
  await expect(sf).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByText('1 de 6 partidas')).toBeVisible()
  await expect(rows(page)).toHaveCount(1)
  await expect(page.getByText('SF Unica · ').first()).toBeVisible()

  await sf.click()
  await page.getByRole('button', { name: 'Simples masculino', exact: true }).click()
  await expect(page.getByText('5 de 6 partidas')).toBeVisible()
})

test('horário de/até, contador, limpar filtros e estado vazio', async ({ page }) => {
  await openAgenda(page)
  await page.getByRole('button', { name: /^Filtros/ }).click()
  await page.getByLabel('Horário de').fill('13:00')
  await page.getByLabel('Horário até').fill('15:00')
  await expect(page.getByText('1 de 6 partidas')).toBeVisible()
  await expect(rows(page)).toHaveCount(1)

  await page.getByLabel('Horário de').fill('20:00')
  await page.getByLabel('Horário até').fill('21:00')
  await expect(page.getByText('0 de 6 partidas')).toBeVisible()
  await expect(page.getByText('Nenhuma partida com esses filtros')).toBeVisible()

  await page.getByRole('button', { name: 'Limpar filtros' }).first().click()
  await expect(page.getByText('6 de 6 partidas')).toBeVisible()
  await expect(page.getByText('Nenhuma partida com esses filtros')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Limpar filtros' })).toHaveCount(0)
  await expect(page.getByLabel('Horário de')).toHaveValue('')
})

test('os filtros ficam na URL e sobrevivem a recarregar a página', async ({ page }) => {
  await openAgenda(page)
  await page.getByRole('button', { name: 'Simples feminino', exact: true }).click()
  await expect(page.getByText('1 de 6 partidas')).toBeVisible()
  await expect(page).toHaveURL(/[?&]disc=WS/)

  await expect(page).toHaveURL(/[?&]aba=agenda/)
  await page.reload()
  // O link reabre direto na Agenda, sem clicar na aba.
  await expect(page.getByRole('tab', { name: 'Agenda', exact: true })).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByText('1 de 6 partidas')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Simples feminino', exact: true })).toHaveAttribute('aria-pressed', 'true')
})

test('o selo Possível conflito marca o mesmo atleta em duas partidas a menos de 30 min', async ({ page }) => {
  await openAgenda(page)
  // As duas partidas do José (10:00 e 10:15) levam o selo; as demais não.
  await expect(page.getByText('Possível conflito', { exact: true })).toHaveCount(2)
  await page.getByRole('button', { name: 'Conflitos', exact: true }).click()
  await expect(page.getByText('2 de 6 partidas')).toBeVisible()
  await expect(page.getByRole('button', { name: /^Agendar partida:.*José Ávila/ })).toHaveCount(2)
})

test('sem violações de acessibilidade com o painel de filtros aberto', async ({ page }) => {
  await openAgenda(page)
  await page.getByRole('button', { name: /^Filtros/ }).click()
  await expect(page.getByLabel('Horário de')).toBeVisible()
  await expectNoViolations(page, 'agenda com painel de filtros')
})

test('"Remover agendamento" apaga horário e quadra e a agenda atualiza', async ({ page }) => {
  // Torneio próprio: não mexe na contagem dos testes acima.
  const own = await prepareTournament({ athleteCount: 2, name: `Remover agenda ${uniqueTag()}` })
  await scheduleMatch(own.matches[0]!.id, null, at('09:30'))
  await page.goto(`${PROFILE_PATH}/admin/tournaments/${own.tournament.id}`)
  await page.getByRole('tab', { name: 'Agenda', exact: true }).click()
  await expect(page.getByText('09:30')).toBeVisible()

  await rows(page).first().click()
  const dialog = page.getByRole('dialog', { name: /Agendar partida/i })
  await dialog.getByRole('button', { name: 'Remover agendamento' }).click()
  await expect(dialog).toBeHidden()
  await expect(page.getByText('Sem horário definido')).toBeVisible()
  expect((await listMatches(own.draw.id))[0]!.scheduledAt).toBeNull()
})

test('remove em lote os horários da categoria filtrada e preserva as outras', async ({ page }) => {
  // Torneio próprio: duas categorias com uma partida cada (2 atletas), as duas agendadas.
  const own = await createTournament({ status: 'in_progress', name: `Lote agenda ${uniqueTag()}` })
  const catX = await createCategory(own.id, { name: 'Lote X', discipline: 'MS' })
  const catY = await createCategory(own.id, { name: 'Lote Y', discipline: 'MS' })
  const men = await createAthletes(4, { gender: 'M', prefix: 'Lote' })
  await registerApproved(catX.id, [men[0]!, men[1]!])
  await registerApproved(catY.id, [men[2]!, men[3]!])
  const drawX = await generateDraw(catX.id)
  const drawY = await generateDraw(catY.id)
  for (const d of [drawX, drawY]) await publishDraw(d.id)
  await scheduleMatch((await listMatches(drawX.id))[0]!.id, null, at('09:00'))
  await scheduleMatch((await listMatches(drawY.id))[0]!.id, null, at('10:00'))

  await page.goto(`${PROFILE_PATH}/admin/tournaments/${own.id}`)
  await page.getByRole('tab', { name: 'Agenda', exact: true }).click()
  await expect(page.getByText('2 de 2 partidas')).toBeVisible()

  await page.getByRole('button', { name: /^Filtros/ }).click()
  await page.getByRole('button', { name: 'Lote X', exact: true }).click()
  await expect(page.getByText('1 de 2 partidas')).toBeVisible()
  await page.getByRole('button', { name: /^Selecionar as filtradas com horário \(1\)/ }).click()
  await page.getByRole('button', { name: 'Remover horários (1)' }).click()
  const dialog = page.getByRole('dialog', { name: 'Remover horários' })
  await expectNoViolations(page, 'diálogo de remover horários')
  await dialog.getByRole('button', { name: 'Remover 1 horário' }).click()
  await expect(dialog).toBeHidden()

  expect((await listMatches(drawX.id))[0]!.scheduledAt).toBeNull()
  expect((await listMatches(drawY.id))[0]!.scheduledAt).not.toBeNull()
  // Sem seleção, a barra de remoção some.
  await expect(page.getByRole('button', { name: /^Remover horários/ })).toBeHidden()
})
