import { expect, test } from '@playwright/test'
import { PROFILE_PATH } from '../support/env.js'
import { prepareTournament } from '../support/factories.js'

// A página do admin tem uma rolagem vertical só (a do conteúdo, `main`). Chave, tabelas dos grupos e abas só podem
// rolar na horizontal: uma área rolável vertical dentro de outra "prende" a roda do mouse e o arrasto.
for (const drawType of ['single_elimination', 'group_then_elimination'] as const) {
  test(`chaveamento do admin (${drawType}): só o conteúdo rola na vertical, a chave só na horizontal`, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 720 })
    const t = await prepareTournament({ athleteCount: 16, drawType })
    await page.goto(`${PROFILE_PATH}/admin/tournaments/${t.tournament.id}`)
    await page.getByRole('tab', { name: 'Chaveamento' }).click()
    const region = page.getByRole('region', { name: /^Chave de/ })
    await expect(region).toBeVisible()

    const verticalScrollers = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('*')]
      .filter((el) => /(auto|scroll)/.test(getComputedStyle(el).overflowY) && el.scrollHeight > el.clientHeight + 1)
      .map((el) => el.id || el.getAttribute('aria-label') || el.tagName.toLowerCase()))
    expect(verticalScrollers).toEqual(['conteudo-principal'])

    // A chave de 16 é mais alta que 80% da janela (o antigo teto) e mesmo assim não vira área rolável.
    const height = await region.evaluate((el) => el.getBoundingClientRect().height)
    if (drawType === 'single_elimination') expect(height).toBeGreaterThan(720 * 0.8)
  })
}
