import { expect, test } from '@playwright/test'
import { PROFILE_PATH } from '../support/env.js'
import { createTournament } from '../support/factories.js'

// Landing page (docs/PLANO_LANDING.md, L1): cartão em "/" e navegação de volta pelo portal público.

test('"/" mostra o cartão com as duas opções', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { level: 1, name: 'Badminton do sorteio ao pódio' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Sou atleta · quero ver resultados' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Acesso para membros BirdieAtlas' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'ou conheça o BirdieAtlas' })).toBeVisible()
})

test('os botões do cartão levam à lista de perfis', async ({ page }) => {
  // A flutuação do cartão (A2) impede o Playwright de ver o botão "estável"; sem movimento ele clica.
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/')
  await page.getByRole('link', { name: 'Acesso para membros BirdieAtlas' }).click()
  await expect(page.getByRole('heading', { level: 2, name: 'Escolha um perfil' })).toBeFocused()
  await expect(page.locator(`a[href="${PROFILE_PATH}"]`)).toBeVisible()
})

test('"ou conheça" leva o foco ao título do primeiro bloco', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('link', { name: 'ou conheça o BirdieAtlas' }).click()
  await expect(page.getByRole('heading', { level: 2, name: 'O que faz' })).toBeFocused()
})

test('no portal, a seta volta à "/" e o logo vai à home do perfil', async ({ page }) => {
  await page.goto(`${PROFILE_PATH}/ranking`)
  await page.getByRole('link', { name: 'BirdieAtlas', exact: true }).click()
  await expect(page).toHaveURL(new RegExp(`${PROFILE_PATH}$`))
  await page.getByRole('link', { name: 'Voltar à página inicial do BirdieAtlas' }).click()
  await expect(page).toHaveURL(/\/$/)
  await expect(page.getByRole('heading', { level: 1, name: 'Badminton do sorteio ao pódio' })).toBeVisible()
})

test('o telão não tem a seta de volta', async ({ page }) => {
  const tournament = await createTournament({ name: `Telão Landing ${Date.now().toString(36)}`, status: 'in_progress' })
  const response = await page.goto(`${PROFILE_PATH}/telao/${tournament.slug}`)
  expect(response?.status()).toBe(200)
  await expect(page.getByRole('heading', { level: 1, name: tournament.name })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Voltar à página inicial do BirdieAtlas' })).toHaveCount(0)
})

test.describe('movimento reduzido', () => {
  test.use({ reducedMotion: 'reduce' })

  test('o cartão não flutua', async ({ page }) => {
    await page.goto('/')
    await expect(page.getByRole('heading', { level: 1, name: 'Badminton do sorteio ao pódio' })).toBeVisible()
    await page.waitForTimeout(1000)
    expect(await page.locator('#cartao > div').evaluate((el) => getComputedStyle(el).transform)).toBe('none')
  })
})
