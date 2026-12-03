import { expect, test } from '@playwright/test'
import { PROFILE_PATH } from '../support/env.js'
import { api, apiCall } from '../support/api.js'
import {
  createAthletes,
  createCategory,
  createTournament,
  generateDraw,
  registerApproved,
  type Tournament,
} from '../support/factories.js'

// Voltar o status um passo no ciclo de vida, para desfazer engano.

test.describe('voltar status do torneio', () => {
  test('API: volta com inscrições até rascunho e recusa sair de em andamento com chave', async () => {
    const t = await createTournament({ status: 'in_progress' })
    const category = await createCategory(t.id)
    await registerApproved(category.id, await createAthletes(4))
    await generateDraw(category.id)

    const blocked = await apiCall<{ error: string; code: string }>('POST', `/tournaments/${t.id}/transition`, { to: 'registration_closed' })
    expect(blocked.status).toBe(409)
    expect(blocked.body.code).toBe('DRAWS_EXIST')
    expect(blocked.body.error).toBeTruthy()

    const skip = await apiCall<{ code: string }>('POST', `/tournaments/${t.id}/transition`, { to: 'registration_open' })
    expect(skip.status).toBe(409)
    expect(skip.body.code).toBe('INVALID_TOURNAMENT_TRANSITION')

    const open = await createTournament({ status: 'registration_closed' })
    const openCategory = await createCategory(open.id)
    await registerApproved(openCategory.id, await createAthletes(2))
    expect((await api.post<Tournament>(`/tournaments/${open.id}/transition`, { to: 'registration_open' })).status).toBe('registration_open')
    expect((await api.post<Tournament>(`/tournaments/${open.id}/transition`, { to: 'draft' })).status).toBe('draft')

    const cancelled = await createTournament()
    await api.post(`/tournaments/${cancelled.id}/transition`, { to: 'cancelled' })
    const fromCancelled = await apiCall<{ code: string }>('POST', `/tournaments/${cancelled.id}/transition`, { to: 'draft' })
    expect(fromCancelled.body.code).toBe('INVALID_TOURNAMENT_TRANSITION')
  })

  test('admin: confirma no diálogo e o status volta', async ({ page }) => {
    const t = await createTournament({ status: 'registration_closed' })
    await page.goto(`${PROFILE_PATH}/admin/tournaments/${t.id}`)

    await page.getByRole('button', { name: 'Voltar para Inscrições abertas' }).click()
    const dialog = page.getByRole('dialog', { name: 'Voltar para Inscrições abertas?' })
    await expect(dialog).toBeVisible()
    await dialog.getByRole('button', { name: 'Manter status' }).click()
    await expect(dialog).toBeHidden()

    await page.getByRole('button', { name: 'Voltar para Inscrições abertas' }).click()
    await dialog.getByRole('button', { name: 'Voltar para Inscrições abertas' }).click()
    await expect(dialog).toBeHidden()
    await expect(page.getByRole('button', { name: 'Voltar para Rascunho' })).toBeVisible()
    expect((await api.get<Tournament>(`/tournaments/${t.id}`)).status).toBe('registration_open')
  })

  test('admin: erro da API aparece no diálogo', async ({ page }) => {
    const t = await createTournament({ status: 'in_progress' })
    const category = await createCategory(t.id)
    await registerApproved(category.id, await createAthletes(4))
    await generateDraw(category.id)
    await page.goto(`${PROFILE_PATH}/admin/tournaments/${t.id}`)

    await page.getByRole('button', { name: 'Voltar para Inscrições encerradas' }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByRole('button', { name: 'Voltar para Inscrições encerradas' }).click()
    await expect(dialog.getByRole('alert')).toContainText('Apague as chaves')
  })
})
