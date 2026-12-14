import { expect, test } from '@playwright/test'
import { API_PORT, PROFILE_PATH } from '../support/env.js'
import { api, apiCall } from '../support/api.js'
import { expectNoViolations } from '../support/axe.js'
import { settle, THEMES, useTheme } from '../support/wcag-page.js'
import { createTournament, uniqueTag } from '../support/factories.js'

// Identidade visual do campeonato: logo enviado (já comprimido no navegador), cores por tema e aplicação nas páginas públicas.

const API_URL = `http://localhost:${API_PORT}`

/** WebP mínimo válido para o teste: cabeçalho RIFF/WEBP e o resto qualquer. */
const fakeWebp = (size = 64) => {
  const bytes = Buffer.alloc(size)
  bytes.write('RIFF', 0, 'ascii')
  bytes.writeUInt32LE(size - 8, 4)
  bytes.write('WEBP', 8, 'ascii')
  return bytes
}
const upload = (bytes: Buffer, mime = 'image/webp') =>
  apiCall<{ id: string; code?: string }>('POST', '/images', { mime, data: bytes.toString('base64'), width: 32, height: 32 })

const branding = (logoImageId: string | null = null) => ({ light: { primary: '#0044cc' }, dark: { primary: '#9cc0ff' }, logoImageId })

test.describe('identidade visual (API)', () => {
  test('envia o logo, serve com cache longo e recusa imagem grande ou de formato falso', async () => {
    const ok = await upload(fakeWebp())
    expect(ok.status).toBe(201)
    const served = await fetch(`${API_URL}/images/${ok.body.id}`)
    expect(served.status).toBe(200)
    expect(served.headers.get('content-type')).toBe('image/webp')
    expect(served.headers.get('cache-control')).toContain('immutable')
    expect(Buffer.from(await served.arrayBuffer()).subarray(8, 12).toString('ascii')).toBe('WEBP')

    expect((await upload(fakeWebp(600 * 1024))).status).toBe(413)
    expect((await upload(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>'))).body.code).toBe('INVALID_IMAGE')
    expect((await upload(fakeWebp(), 'image/svg+xml')).status).toBe(400)
    expect((await fetch(`${API_URL}/images/inexistente`)).status).toBe(404)
  })

  test('grava a identidade no torneio, valida a cor e o logo, e a página pública recebe', async () => {
    const t = await createTournament({ status: 'in_progress', name: `Identidade ${uniqueTag()}` })
    const logo = (await upload(fakeWebp())).body.id

    const bad = await apiCall('PUT', `/tournaments/${t.id}`, { branding: { light: { primary: 'azul' }, dark: { primary: '#9cc0ff' } } })
    expect(bad.status).toBe(400)
    const missing = await apiCall<{ code?: string }>('PUT', `/tournaments/${t.id}`, { branding: branding('nao-existe') })
    expect(missing.status).toBe(422)
    expect(missing.body.code).toBe('IMAGE_NOT_FOUND')

    expect((await apiCall('PUT', `/tournaments/${t.id}`, { branding: branding(logo) })).status).toBe(200)
    const summary = await api.get<{ tournament: { branding: { light: { primary: string }; logoImageId: string } } }>(`/tournaments/${t.id}/public-summary`)
    expect(summary.tournament.branding).toMatchObject({ light: { primary: '#0044cc' }, logoImageId: logo })

    expect((await apiCall('PUT', `/tournaments/${t.id}`, { branding: null })).status).toBe(200)
    expect((await api.get<{ tournament: { branding: unknown } }>(`/tournaments/${t.id}/public-summary`)).tournament.branding).toBeNull()
  })
})

test.describe('identidade visual (interface)', () => {
  test('o admin define as cores, o contraste ruim bloqueia e a página pública usa as cores', async ({ page }) => {
    const t = await createTournament({ status: 'in_progress', name: `Identidade UI ${uniqueTag()}` })
    await page.goto(`${PROFILE_PATH}/admin/tournaments/${t.id}`)
    await page.getByRole('tab', { name: 'Configurações' }).click()
    const save = page.getByRole('button', { name: 'Salvar identidade' })

    // Amarelo no tema claro não tem contraste: avisa e não deixa salvar.
    const light = page.getByLabel('Cor principal (tema claro)', { exact: true })
    await light.fill('#ffd400')
    await expect(page.getByText('Cor clara demais para o tema claro')).toBeVisible()
    await expect(save).toBeDisabled()

    await light.fill('#0044cc')
    await page.getByLabel('Cor principal (tema escuro)', { exact: true }).fill('#9cc0ff')
    await expect(save).toBeEnabled()
    await save.click()
    await expect(page.getByText('Salvo.')).toBeVisible()

    await page.goto(`${PROFILE_PATH}/t/${t.slug}`)
    const primary = await page.locator('[data-brand]').first().evaluate((el) => getComputedStyle(el).getPropertyValue('--primary').trim())
    expect(primary).toBe('#0044cc')
  })

  test('o admin envia o logo pelo recorte: vira WebP comprimido e aparece na página pública', async ({ page }) => {
    const t = await createTournament({ status: 'in_progress', name: `Logo UI ${uniqueTag()}` })
    // PNG 1x1 transparente.
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64')
    await page.goto(`${PROFILE_PATH}/admin/tournaments/${t.id}`)
    await page.getByRole('tab', { name: 'Configurações' }).click()
    await page.getByRole('button', { name: 'Enviar logo' }).click()
    const dialog = page.getByRole('dialog', { name: 'Logo do campeonato' })
    await dialog.getByLabel('Imagem').setInputFiles({ name: 'logo.png', mimeType: 'image/png', buffer: png })
    await expect(dialog.getByRole('group', { name: 'Área de recorte' })).toBeVisible()
    await dialog.getByRole('button', { name: 'Usar este recorte' }).click()
    await expect(dialog).toBeHidden()
    await expect(page.getByAltText('Logo atual do campeonato')).toBeVisible()
    await page.getByRole('button', { name: 'Salvar identidade' }).click()
    await expect(page.getByText('Salvo.')).toBeVisible()

    const saved = await api.get<{ tournament: { branding: { logoImageId: string } } }>(`/tournaments/${t.id}/public-summary`)
    const served = await fetch(`${API_URL}/images/${saved.tournament.branding.logoImageId}`)
    expect(served.headers.get('content-type')).toBe('image/webp')
    await page.goto(`${PROFILE_PATH}/t/${t.slug}`)
    await expect(page.getByAltText(`Logo de ${t.name}`)).toBeVisible()
  })

  for (const theme of THEMES) {
    test(`editor e página pública com identidade sem violações de acessibilidade (${theme})`, async ({ page }) => {
      const t = await createTournament({ status: 'in_progress', name: `Identidade A11y ${uniqueTag()}` })
      await apiCall('PUT', `/tournaments/${t.id}`, { branding: branding() })
      await useTheme(page, theme)
      await page.goto(`${PROFILE_PATH}/admin/tournaments/${t.id}`)
      await page.getByRole('tab', { name: 'Configurações' }).click()
      await expect(page.getByRole('button', { name: 'Salvar identidade' })).toBeVisible()
      await settle(page)
      await expectNoViolations(page, `identidade visual (editor) [${theme}]`)

      await page.getByRole('button', { name: 'Enviar logo' }).click()
      await expect(page.getByRole('dialog', { name: 'Logo do campeonato' })).toBeVisible()
      await settle(page)
      await expectNoViolations(page, `identidade visual (recorte) [${theme}]`)
      await page.getByRole('button', { name: 'Cancelar' }).click()

      await page.goto(`${PROFILE_PATH}/t/${t.slug}`)
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
      await settle(page)
      await expectNoViolations(page, `página pública com identidade [${theme}]`)
    })
  }
})
