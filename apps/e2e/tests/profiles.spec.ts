import { expect, test } from '@playwright/test'
import { PROFILE_PATH, TENANT_SLUG } from '../support/env.js'
import { expandProfileList } from '../support/landing.js'
import { createAthlete, createTenant, createTournament, uniqueTag, type Athlete, type Tenant, type Tournament } from '../support/factories.js'

// Perfis na web (A3): lista em `/`, redirects das rotas antigas, isolamento entre perfis e criação pela tela.
// O perfil A é o padrão (fpb-sp); o perfil B é criado aqui. O E2E roda sem ADMIN_PIN: não há PIN mestre.

let tenantB: Tenant
let sharedSlug: string
let tournamentA: Tournament
let tournamentB: Tournament
let athleteA: Athlete
let athleteB: Athlete

test.beforeAll(async () => {
  tenantB = await createTenant()
  sharedSlug = `torneio-comum-${uniqueTag()}`
  tournamentA = await createTournament({ slug: sharedSlug, name: `Torneio do A ${uniqueTag()}` })
  tournamentB = await createTournament({ slug: sharedSlug, name: `Torneio do B ${uniqueTag()}`, tenant: tenantB.slug })
  athleteA = await createAthlete({ name: `Atleta do Perfil A ${uniqueTag()}` })
  athleteB = await createAthlete({ name: `Atleta do Perfil B ${uniqueTag()}`, tenant: tenantB.slug })
})

test('o caminho de membros em "/" lista o perfil padrão e o perfil B, com link para o admin', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/')
  await page.getByRole('button', { name: 'Acesso para membros BirdieAtlas' }).click()
  await expandProfileList(page)
  await expect(page.getByRole('link', { name: new RegExp(tenantB.name) })).toHaveAttribute('href', `/p/${tenantB.slug}/admin`)
  await expect(page.locator(`#cartao a[href="${PROFILE_PATH}/admin"]`)).toBeVisible()
  await expect(page.locator('#cartao').getByRole('button', { name: 'Criar perfil' })).toHaveCount(1)
})

test.describe('redirects das rotas antigas', () => {
  test('/t/<slug> vai para o perfil padrão', async ({ page }) => {
    await page.goto(`/t/${tournamentA.slug}`)
    await expect(page).toHaveURL(new RegExp(`${PROFILE_PATH}/t/${tournamentA.slug}$`))
    await expect(page.getByRole('heading', { name: tournamentA.name }).first()).toBeVisible()
  })

  test('/admin vai para o admin do perfil padrão', async ({ page }) => {
    await page.goto('/admin')
    await expect(page).toHaveURL(new RegExp(`${PROFILE_PATH}/admin$`))
    await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible()
  })

  test('/r/<perfil> vai para /p/<perfil>/ranking', async ({ page }) => {
    await page.goto(`/r/${TENANT_SLUG}`)
    await expect(page).toHaveURL(new RegExp(`${PROFILE_PATH}/ranking$`))
    await expect(page.getByRole('heading', { level: 1, name: 'Ranking' })).toBeVisible()

    await page.goto(`/r/${tenantB.slug}`)
    await expect(page).toHaveURL(new RegExp(`/p/${tenantB.slug}/ranking$`))
  })
})

test.describe('isolamento entre perfis', () => {
  test('o mesmo slug de torneio mostra o torneio de cada perfil', async ({ page }) => {
    await page.goto(`/p/${tenantB.slug}/t/${sharedSlug}`)
    await expect(page.getByRole('heading', { name: tournamentB.name }).first()).toBeVisible()
    await expect(page.getByText(tournamentA.name)).toHaveCount(0)

    await page.goto(`${PROFILE_PATH}/t/${sharedSlug}`)
    await expect(page.getByRole('heading', { name: tournamentA.name }).first()).toBeVisible()
    await expect(page.getByText(tournamentB.name)).toHaveCount(0)
  })

  test('o admin do perfil B lista só os atletas de B', async ({ page }) => {
    await page.goto(`/p/${tenantB.slug}/admin/athletes`)
    await expect(page.getByRole('cell', { name: athleteB.name }).last()).toBeVisible()
    await expect(page.getByText(athleteA.name)).toHaveCount(0)
  })
})

test('perfil inexistente responde 404', async ({ page }) => {
  const response = await page.goto('/p/inexistente')
  expect(response?.status()).toBe(404)
})

test('"Criar perfil" pela tela leva ao novo perfil', async ({ page }) => {
  const tag = uniqueTag()
  const slug = `criado-${tag}`
  await page.goto('/')
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.getByRole('button', { name: 'Acesso para membros BirdieAtlas' }).click()
  await page.locator('#cartao').getByRole('button', { name: 'Criar perfil' }).click()
  const dialog = page.getByRole('dialog', { name: 'Criar perfil' })
  await dialog.getByLabel('Nome').fill(`Criado pela Tela ${tag}`)
  await expect(dialog.getByLabel(/Endereço/)).toHaveValue(slug.replace(/^criado-/, 'criado-pela-tela-'))
  await dialog.getByLabel(/Endereço/).fill(slug)
  await dialog.getByLabel('PIN do perfil').fill('12345678')
  await dialog.getByLabel('Confirmar PIN').fill('12345678')
  await expect(dialog.getByLabel('PIN mestre')).toHaveCount(0)
  await dialog.getByRole('button', { name: 'Criar perfil' }).click()
  await expect(page).toHaveURL(new RegExp(`/p/${slug}$`))
})
