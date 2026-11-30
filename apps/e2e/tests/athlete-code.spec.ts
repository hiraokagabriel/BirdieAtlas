import { expect, test } from '@playwright/test'
import { PROFILE_PATH } from '../support/env.js'
import { api } from '../support/api.js'
import { createAthlete, type Athlete } from '../support/factories.js'

// Código público do atleta (6 dígitos): criação, busca no admin e no portal, perfil e API.

interface Page<T> {
  data: T[]
}

let athlete: Athlete
let other: Athlete

test.beforeAll(async () => {
  athlete = await createAthlete()
  other = await createAthlete()
})

test('atletas criados pela API têm código de 6 dígitos e distinto', () => {
  expect(String(athlete.publicCode)).toMatch(/^[1-9]\d{5}$/)
  expect(String(other.publicCode)).toMatch(/^[1-9]\d{5}$/)
  expect(athlete.publicCode).not.toBe(other.publicCode)
})

test('admin: a linha mostra o código e a busca por código filtra para o atleta', async ({ page }) => {
  await page.goto(`${PROFILE_PATH}/admin/athletes`)
  await page.getByRole('searchbox', { name: 'Buscar atletas por nome ou código' }).fill(String(athlete.publicCode))

  const row = page.getByRole('row', { name: new RegExp(athlete.name) })
  await expect(row).toBeVisible()
  await expect(row).toContainText(String(athlete.publicCode))
  await expect(page.getByRole('row', { name: new RegExp(other.name) })).toHaveCount(0)
})

test('home pública: buscar pelo código encontra o atleta e mostra o código', async ({ page }) => {
  await page.goto(PROFILE_PATH)
  await page.getByRole('searchbox', { name: 'Buscar atletas e clubes' }).fill(String(athlete.publicCode))
  await page.getByRole('button', { name: 'Buscar' }).click()
  await expect(page).toHaveURL(/[?]q=/)

  const hit = page.getByRole('region', { name: /Resultados para/ }).getByRole('link', { name: new RegExp(athlete.name) })
  await expect(hit).toBeVisible()
  await expect(hit).toContainText(`Código ${athlete.publicCode}`)
})

test('perfil público mostra o código', async ({ page }) => {
  await page.goto(`${PROFILE_PATH}/a/${athlete.id}`)
  await expect(page.getByText(`Código ${athlete.publicCode}`)).toBeVisible()
})

test.describe('API', () => {
  test('GET /athletes/search?q=<código> devolve o atleta', async () => {
    const found = await api.get<Page<{ id: string; publicCode: number }>>(`/athletes/search?q=${athlete.publicCode}`)
    expect(found.data.map((a) => a.id)).toContain(athlete.id)
    expect(found.data.find((a) => a.id === athlete.id)?.publicCode).toBe(athlete.publicCode)
  })

  test('GET /tenants não expõe adminPinHash', async () => {
    const tenants = await api.get<Page<Record<string, unknown>>>('/tenants')
    expect(tenants.data.length).toBeGreaterThan(0)
    for (const tenant of tenants.data) expect(tenant).not.toHaveProperty('adminPinHash')
  })
})
