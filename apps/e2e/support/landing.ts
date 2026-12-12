import type { Page } from '@playwright/test'
import { expect } from '@playwright/test'
import { apiCall } from './api.js'

/** O cartão mostra 6 perfis antes do "Ver todos" (VISIBLE_PROFILES em profile-picker.tsx). */
const VISIBLE_PROFILES = 6

/** Expande a lista de perfis do cartão só quando a API diz que há mais de 6; não depende de adivinhar pela tela. */
export async function expandProfileList(page: Page): Promise<void> {
  const res = await apiCall<{ pagination: { total: number } }>('GET', '/tenants?pageSize=1')
  if (res.body.pagination.total > VISIBLE_PROFILES) await page.getByRole('button', { name: /Ver todos/ }).click()
  else await expect(page.getByRole('button', { name: /Ver todos/ })).toHaveCount(0)
}
