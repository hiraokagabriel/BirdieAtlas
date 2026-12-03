import { expect, test } from '@playwright/test'
import { PROFILE_PATH } from '../support/env.js'
import { api, apiCall } from '../support/api.js'
import {
  createAthletes, createCategory, createTournament, generateDraw, listMatches, publishDraw, recordResult,
  registerApproved, transition, uniqueTag,
} from '../support/factories.js'

// Apagar a chave: some com partidas e resultados, as inscrições ficam e a chave pode ser gerada de novo.

async function drawsOf(categoryId: string): Promise<{ id: string }[]> {
  return api.get<{ id: string }[]>(`/tournaments/categories/${categoryId}/draws`)
}

test.describe('apagar chave', () => {
  test('apaga com resultados e permite gerar de novo; bloqueia publicada e torneio encerrado', async () => {
    const tournament = await createTournament({ status: 'in_progress' })
    const category = await createCategory(tournament.id)
    await registerApproved(category.id, await createAthletes(4, { gender: 'M' }))

    const draw = await generateDraw(category.id)
    const [first] = (await listMatches(draw.id)).filter((m) => m.registration1Id && m.registration2Id)
    await recordResult(first!.id)

    await publishDraw(draw.id)
    const published = await apiCall('DELETE', `/draws/${draw.id}`)
    expect(published.status).toBe(409)
    expect(published.body).toMatchObject({ code: 'DRAW_PUBLISHED' })

    await api.post(`/draws/${draw.id}/unpublish`)
    expect((await apiCall('DELETE', `/draws/${draw.id}`)).status).toBe(204)
    expect(await drawsOf(category.id)).toHaveLength(0)
    expect(await listMatches(draw.id)).toHaveLength(0)
    expect((await apiCall('DELETE', `/draws/${draw.id}`)).status).toBe(404)

    const again = await generateDraw(category.id)
    expect(await listMatches(again.id)).not.toHaveLength(0)

    await transition(tournament.id, 'cancelled')
    const locked = await apiCall('DELETE', `/draws/${again.id}`)
    expect(locked.status).toBe(409)
    expect(locked.body).toMatchObject({ code: 'TOURNAMENT_LOCKED' })
  })

  test('o admin apaga a chave pelo diálogo de confirmação', async ({ page }) => {
    const tag = uniqueTag()
    const tournament = await createTournament({ status: 'in_progress', name: `Apagar ${tag}` })
    const category = await createCategory(tournament.id, { name: `Simples ${tag}` })
    await registerApproved(category.id, await createAthletes(4, { gender: 'M' }))
    await generateDraw(category.id)

    await page.goto(`${PROFILE_PATH}/admin/tournaments/${tournament.id}`)
    await page.getByRole('tab', { name: 'Chaveamento' }).click()
    await page.getByRole('button', { name: 'Apagar chave' }).click()
    const dialog = page.getByRole('dialog', { name: 'Apagar chave' })
    await expect(dialog).toBeVisible()
    await dialog.getByRole('button', { name: 'Apagar chave' }).click()
    await expect(dialog).toBeHidden()
    await expect(page.getByRole('button', { name: 'Sortear chave' })).toBeVisible()
    expect(await drawsOf(category.id)).toHaveLength(0)
  })
})
