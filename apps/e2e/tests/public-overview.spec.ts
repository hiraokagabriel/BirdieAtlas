import { expect, test } from '@playwright/test'
import { PROFILE_PATH } from '../support/env.js'
import {
  createAthletes, createCategory, createTournament, generateDraw, listMatches, publishDraw,
  playWholeDraw, registerApproved, scheduleMatch, uniqueTag,
} from '../support/factories.js'

// Visão geral pública: números do torneio e jogos em ordem cronológica, com uma aba por dia de jogo.
// Horários em America/Sao_Paulo (o mesmo fuso do navegador do E2E).

const DAY_1 = '2098-05-02'
const DAY_2 = '2098-05-03'

test('a Visão geral abre primeiro, mostra números e uma aba por dia com os jogos daquele dia', async ({ page }) => {
  const tournament = await createTournament({ status: 'in_progress', name: `Visão Geral ${uniqueTag()}` })
  const category = await createCategory(tournament.id, { name: 'SM Geral', discipline: 'MS' })
  const athletes = await createAthletes(4, { gender: 'M', prefix: 'Geral' })
  await registerApproved(category.id, athletes)
  const draw = await generateDraw(category.id)
  await publishDraw(draw.id)
  const matches = await listMatches(draw.id)
  const firstRound = Math.max(...matches.map((m) => m.round))
  const semis = matches.filter((m) => m.round === firstRound)
  const final = matches.find((m) => m.round === 1)!
  await scheduleMatch(semis[0]!.id, null, `${DAY_1}T09:00:00-03:00`)
  await scheduleMatch(semis[1]!.id, null, `${DAY_1}T10:00:00-03:00`)
  await scheduleMatch(final.id, null, `${DAY_2}T15:00:00-03:00`)

  await page.goto(`${PROFILE_PATH}/t/${tournament.slug}`)
  await expect(page.getByRole('tab', { name: 'Visão geral', selected: true })).toBeVisible()
  await expect(page.getByText('Jogos concluídos', { exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { level: 3, name: 'Jogos em ordem cronológica' })).toBeVisible()

  const days = page.getByRole('tablist', { name: 'Dias do campeonato' })
  await expect(days.getByRole('tab')).toHaveCount(3) // 2 dias + "Sem horário" (a disputa de 3º lugar não foi agendada)
  await expect(days.getByRole('tab', { name: 'Sem horário' })).toBeVisible()
  await expect(days.getByRole('tab').first()).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByText('2 de 4 partidas')).toBeVisible()

  await days.getByRole('tab').nth(1).click()
  await expect(page.getByText('1 de 4 partidas')).toBeVisible()
  await expect(page.getByText('15:00')).toBeVisible()
})

test('com um só dia de jogo não há abas de dia', async ({ page }) => {
  const tournament = await createTournament({ status: 'in_progress', name: `Um Dia ${uniqueTag()}` })
  const category = await createCategory(tournament.id, { name: 'SF Um Dia', discipline: 'WS' })
  const athletes = await createAthletes(2, { gender: 'F', prefix: 'UmDia' })
  await registerApproved(category.id, athletes)
  const draw = await generateDraw(category.id)
  await publishDraw(draw.id)
  await scheduleMatch((await listMatches(draw.id))[0]!.id, null, `${DAY_1}T09:00:00-03:00`)

  await page.goto(`${PROFILE_PATH}/t/${tournament.slug}`)
  await expect(page.getByText('1 de 1 partidas')).toBeVisible()
  await expect(page.getByRole('tablist', { name: 'Dias do campeonato' })).toHaveCount(0)
})

test('a Visão geral lista os resultados na ordem em que foram lançados, da semifinal à final', async ({ page }) => {
  const tournament = await createTournament({ status: 'in_progress', name: `Resultados ${uniqueTag()}` })
  const category = await createCategory(tournament.id, { name: 'SM Resultados', discipline: 'MS' })
  const athletes = await createAthletes(4, { gender: 'M', prefix: 'Resultado' })
  await registerApproved(category.id, athletes)
  const draw = await generateDraw(category.id)
  await publishDraw(draw.id)

  await page.goto(`${PROFILE_PATH}/t/${tournament.slug}`)
  const section = page.getByRole('region', { name: 'Resultados na ordem em que aconteceram' })
  await expect(section.getByText('Nenhuma partida encerrada ainda')).toBeVisible()

  await playWholeDraw(draw.id)
  await page.reload()
  const rows = section.getByRole('listitem')
  await expect(rows).toHaveCount(4) // 2 semifinais, a final e a disputa de 3º lugar
  const texts = await rows.allInnerTexts()
  const phaseAt = (re: RegExp) => texts.findIndex((t) => re.test(t))
  expect(phaseAt(/· Semifinal/)).toBeLessThan(phaseAt(/· Final/))
  expect(texts.filter((t) => /· Semifinal/.test(t))).toHaveLength(2)
  expect(Math.max(...texts.map((t, i) => (/· Semifinal/.test(t) ? i : -1)))).toBeLessThan(phaseAt(/· Final/))
  await expect(rows.first()).toContainText('21-')
})
