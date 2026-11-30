import { expect, test } from '@playwright/test'
import { apiCall } from '../support/api.js'
import { TENANT_SLUG } from '../support/env.js'
import { createAthlete, createTenant, uniqueTag, type Athlete, type Tenant } from '../support/factories.js'

// Importar atleta de outro perfil (Fase B): sugestões, importação, CSV e regras de conflito.

interface Candidate {
  id: string
  publicCode: number
  name: string
  tenantName: string
  tenantSlug: string
}
interface Copy {
  id: string
  publicCode: number
  name: string
  birthYear?: number | null
}

const YEAR = 1987

let tenantB: Tenant

test.beforeAll(async () => {
  tenantB = await createTenant()
})

/** Origem no perfil A com ano; nome único e acentuado. */
function createSource(): Promise<Athlete> {
  return createAthlete({ name: `José Álvaro Imp ${uniqueTag()}`, birthYear: YEAR, tenant: TENANT_SLUG })
}

async function candidates(person: object): Promise<Candidate[]> {
  const res = await apiCall<{ data: Candidate[][] }>('POST', '/athletes/import-candidates', { people: [person] }, { tenant: tenantB.slug })
  expect(res.status).toBe(200)
  return res.body.data[0] ?? []
}

function importFrom(sourceAthleteId: string, birthYear?: number) {
  return apiCall<Copy & { code?: string }>(
    'POST',
    '/athletes/import-from-profile',
    { sourceAthleteId, ...(birthYear ? { birthYear } : {}) },
    { tenant: tenantB.slug },
  )
}

test.describe('API', () => {
  test('candidatos: nome com caixa e acento diferentes + ano casa; ano diferente não; sem birthYear na resposta', async () => {
    const source = await createSource()
    const variant = source.name.toUpperCase().replace('JOSÉ ÁLVARO', 'jose alvaro')
    const found = await candidates({ name: variant, birthYear: YEAR })
    expect(found.map((c) => c.id)).toEqual([source.id])
    expect(found[0]).not.toHaveProperty('birthYear')
    expect(found[0]?.tenantSlug).toBe(TENANT_SLUG)
    expect(await candidates({ name: source.name, birthYear: YEAR + 1 })).toEqual([])
  })

  test('candidatos: o código casa', async () => {
    const source = await createSource()
    const found = await candidates({ code: String(source.publicCode) })
    expect(found.map((c) => c.id)).toEqual([source.id])
  })

  test('importar: 201, mesmo código, ano do corpo; repetir dá 409 e o candidato some', async () => {
    const source = await createSource()
    const res = await importFrom(source.id, 1990)
    expect(res.status).toBe(201)
    expect(res.body.publicCode).toBe(source.publicCode)
    expect(res.body.birthYear).toBe(1990)

    const again = await importFrom(source.id, 1990)
    expect(again.status).toBe(409)
    expect((again.body as unknown as { code: string }).code).toBe('ATHLETE_ALREADY_IN_PROFILE')

    expect(await candidates({ code: String(source.publicCode) })).toEqual([])
  })

  test('importar sem ano deixa birthYear nulo', async () => {
    const source = await createSource()
    const res = await importFrom(source.id)
    expect(res.status).toBe(201)
    expect(res.body.birthYear ?? null).toBeNull()
  })

  test('origem excluída dá 404 SOURCE_ATHLETE_NOT_FOUND', async () => {
    const source = await createSource()
    const del = await apiCall('DELETE', `/athletes/${source.id}`, undefined, { tenant: TENANT_SLUG })
    expect(del.ok).toBe(true)
    const res = await importFrom(source.id, YEAR)
    expect(res.status).toBe(404)
    expect((res.body as unknown as { code: string }).code).toBe('SOURCE_ATHLETE_NOT_FOUND')
  })

  test('atleta novo criado em B tem código diferente do da origem', async () => {
    const source = await createSource()
    const fresh = await createAthlete({ tenant: tenantB.slug })
    expect(fresh.publicCode).not.toBe(source.publicCode)
  })

  test('busca por código em B acha a cópia; excluir a cópia permite importar de novo', async () => {
    const source = await createSource()
    const res = await importFrom(source.id, YEAR)
    expect(res.status).toBe(201)

    const search = await apiCall<{ data: { id: string }[] }>('GET', `/athletes/search?q=${source.publicCode}`, undefined, { tenant: tenantB.slug })
    expect(search.body.data.map((a) => a.id)).toContain(res.body.id)

    const del = await apiCall('DELETE', `/athletes/${res.body.id}`, undefined, { tenant: tenantB.slug })
    expect(del.ok).toBe(true)
    expect((await importFrom(source.id, YEAR)).status).toBe(201)
  })
})

test.describe('UI', () => {
  test('Novo atleta: sugestão por nome e ano, importar e ver a linha com o mesmo código', async ({ page }) => {
    const source = await createSource()
    await page.goto(`/p/${tenantB.slug}/admin/athletes`)
    await page.getByRole('button', { name: 'Novo atleta' }).click()
    const dialog = page.getByRole('dialog', { name: 'Novo atleta' })
    await dialog.getByLabel('Nome completo').fill(source.name.toLowerCase())
    await dialog.getByLabel('Ano de nascimento (opcional)').fill(String(YEAR))
    await expect(dialog.getByRole('heading', { name: 'Já cadastrado em outro perfil' })).toBeVisible()
    await dialog.getByRole('button', { name: new RegExp(`^Importar ${source.name} de `) }).click()
    await expect(dialog).toBeHidden()

    await page.getByRole('searchbox', { name: /Buscar atletas/ }).fill(source.name)
    const row = page.getByRole('row', { name: new RegExp(source.name) })
    await expect(row).toBeVisible()
    await expect(row).toContainText(String(source.publicCode))
  })

  test('Novo atleta: sugestão pelo código da origem', async ({ page }) => {
    const source = await createSource()
    await page.goto(`/p/${tenantB.slug}/admin/athletes`)
    await page.getByRole('button', { name: 'Novo atleta' }).click()
    const dialog = page.getByRole('dialog', { name: 'Novo atleta' })
    await dialog.getByLabel('Buscar por código em outro perfil (opcional)').fill(String(source.publicCode))
    await expect(dialog.getByRole('heading', { name: 'Já cadastrado em outro perfil' })).toBeVisible()
    await expect(dialog.getByRole('button', { name: new RegExp(`^Importar ${source.name}`) })).toBeVisible()
  })

  test('CSV: a linha que casa vem marcada para importar e o resultado conta "1 vindo de outro perfil"', async ({ page }) => {
    const source = await createSource()
    await page.goto(`/p/${tenantB.slug}/admin/athletes`)
    await page.getByRole('button', { name: 'Importar CSV' }).click()
    const dialog = page.getByRole('dialog', { name: /Importar atletas/ })
    await dialog.locator('input[type="file"]').setInputFiles({
      name: 'atletas.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(`name,gender,birthYear,nationality,code\n${source.name},M,${YEAR},BR,\n`),
    })
    await expect(dialog.getByRole('heading', { name: /Encontrados em outros perfis/ })).toBeVisible()
    await expect(dialog.getByRole('radio', { name: /^Usar o cadastro de .* \(código/ })).toBeChecked()
    await dialog.getByRole('button', { name: /^Importar 1 atleta/ }).click()
    await expect(dialog.getByText('1 importado (1 vindo de outro perfil)')).toBeVisible()
  })
})
