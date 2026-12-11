import { expect, test } from '@playwright/test'
import { PROFILE_PATH } from '../support/env.js'
import { prepareTournament, uniqueTag } from '../support/factories.js'

// Impressão da chave: o cabeçalho do torneio e a chave saem na mesma página A4 paisagem, sem página em branco
// antes ou depois (antes, a página nomeada só no bloco da chave forçava quebras ao redor dele).

function pageCount(pdf: Buffer): number {
  return (pdf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) ?? []).length
}

test('chave pequena imprime numa página só, com o cabeçalho', async ({ page }) => {
  const prepared = await prepareTournament({ athleteCount: 8, name: `Impressão ${uniqueTag()}` })
  await page.goto(`${PROFILE_PATH}/t/${prepared.tournament.slug}?aba=chaves`)
  await expect(page.getByRole('region', { name: /^Chave de/ })).toBeVisible()
  await page.emulateMedia({ media: 'print' })
  await page.evaluate(() => window.dispatchEvent(new Event('beforeprint')))
  const pdf = await page.pdf({ preferCSSPageSize: true, printBackground: true })
  expect(pageCount(pdf)).toBe(1)
})

test('chave de 64 imprime espelhada numa página só', async ({ page }) => {
  const prepared = await prepareTournament({ athleteCount: 40, name: `Impressão grande ${uniqueTag()}` })
  await page.goto(`${PROFILE_PATH}/t/${prepared.tournament.slug}?aba=chaves`)
  await expect(page.getByRole('region', { name: /^Chave de/ })).toBeVisible()
  await page.emulateMedia({ media: 'print' })
  await page.evaluate(() => window.dispatchEvent(new Event('beforeprint')))
  // Metade de cima à esquerda, de baixo à direita, final no centro: tudo numa A4 paisagem.
  await expect(page.getByLabel('Chave espelhada para impressão')).toBeVisible()
  const pdf = await page.pdf({ preferCSSPageSize: true, printBackground: true })
  expect(pageCount(pdf)).toBe(1)
})
