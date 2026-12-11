import { expect, test } from '@playwright/test'
import { PROFILE_PATH } from '../support/env.js'
import { expectNoHorizontalScroll } from '../support/a11y-checks.js'
import { createClub, uniqueTag } from '../support/factories.js'

// Clube de nome longo alarga o <select> de clube dos filtros; em 320 px a página não pode rolar na horizontal (1.4.10).
test('lista de atletas em 320 px não rola na horizontal com clube de nome longo', async ({ page }) => {
  await createClub({ name: `Associação Esportiva e Recreativa de Badminton da Região Metropolitana ${uniqueTag()}` })
  await page.setViewportSize({ width: 320, height: 640 })
  await page.goto(`${PROFILE_PATH}/admin/athletes`)
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await expect(page.getByLabel('Clube')).toBeVisible()
  await expectNoHorizontalScroll(page, 'atletas em 320px')
})
