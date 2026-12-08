import { expect, test, type Page } from '@playwright/test'
import { PROFILE_PATH } from '../support/env.js'
import { expectNoViolations } from '../support/axe.js'
import { createCategory, createTournament, uniqueTag } from '../support/factories.js'

// O admin reordena as classes (linhas) da grade Modalidade × Classe; a ordem fica salva e vale na página pública.

const rowOrder = (page: Page) => page.getByRole('group', { name: 'Categoria' }).getByRole('rowheader').allInnerTexts()

test('reordenar as classes da grade pelo teclado salva a ordem e vale na página pública', async ({ page }) => {
  const tag = uniqueTag()
  const tournament = await createTournament({ name: `Ordem das Classes ${tag}`, status: 'registration_open' })
  for (const k of ['A', 'B', 'Sub 15']) {
    await createCategory(tournament.id, { name: `Simples Masculino ${k}`, discipline: 'MS' })
    await createCategory(tournament.id, { name: `Simples Feminino ${k}`, discipline: 'WS' })
    await createCategory(tournament.id, { name: `Duplas Mistas ${k}`, discipline: 'XD' })
  }

  await page.goto(`${PROFILE_PATH}/admin/tournaments/${tournament.id}`)
  await page.getByRole('button', { name: /^Categoria: .*9 categorias/ }).click()
  await expect.poll(() => rowOrder(page)).toEqual(['A', 'B', 'Sub 15'])
  await expect(page.getByRole('button', { name: 'Subir A' })).toBeDisabled()
  await expectNoViolations(page, 'grade de categorias com reordenação')

  // Pelo teclado: foco no botão e Enter. "Sub 15" sobe duas vezes e vira a primeira classe.
  const saved = page.waitForResponse((r) => r.url().endsWith('/categories/order') && r.request().method() === 'PUT')
  await page.getByRole('button', { name: 'Subir Sub 15' }).focus()
  await page.keyboard.press('Enter')
  expect((await saved).status()).toBe(204)
  await expect.poll(() => rowOrder(page)).toEqual(['A', 'Sub 15', 'B'])
  const savedAgain = page.waitForResponse((r) => r.url().endsWith('/categories/order') && r.request().method() === 'PUT')
  await page.getByRole('button', { name: 'Subir Sub 15' }).click()
  expect((await savedAgain).status()).toBe(204)
  await expect.poll(() => rowOrder(page)).toEqual(['Sub 15', 'A', 'B'])

  // Persistiu: recarregar mantém a ordem nova no admin.
  await page.reload()
  await page.getByRole('button', { name: /^Categoria: .*9 categorias/ }).click()
  await expect.poll(() => rowOrder(page)).toEqual(['Sub 15', 'A', 'B'])

  // Página pública: a grade segue a mesma ordem e não oferece reordenar.
  await page.goto(`${PROFILE_PATH}/t/${tournament.slug}?aba=chaves`)
  await page.getByRole('button', { name: /^Categoria: .*9 categorias/ }).click()
  await expect.poll(() => rowOrder(page)).toEqual(['Sub 15', 'A', 'B'])
  await expect(page.getByRole('button', { name: /^Subir / })).toHaveCount(0)
})

test('arrastar uma classe com o mouse muda a ordem', async ({ page }) => {
  const tag = uniqueTag()
  const tournament = await createTournament({ name: `Arrastar Classes ${tag}`, status: 'registration_open' })
  for (const k of ['A', 'B', 'C']) {
    await createCategory(tournament.id, { name: `Simples Masculino ${k}`, discipline: 'MS' })
    await createCategory(tournament.id, { name: `Simples Feminino ${k}`, discipline: 'WS' })
    await createCategory(tournament.id, { name: `Duplas Mistas ${k}`, discipline: 'XD' })
  }
  await page.goto(`${PROFILE_PATH}/admin/tournaments/${tournament.id}`)
  await page.getByRole('button', { name: /^Categoria: .*9 categorias/ }).click()
  const grid = page.getByRole('group', { name: 'Categoria' })
  await grid.getByRole('row', { name: /^C Subir/ }).dragTo(grid.getByRole('row', { name: /^A Subir/ }))
  await expect.poll(() => rowOrder(page)).toEqual(['C', 'A', 'B'])
})
