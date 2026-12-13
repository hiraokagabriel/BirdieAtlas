import { expect, test } from '@playwright/test'
import { PROFILE_PATH } from '../support/env.js'
import { api, apiCall } from '../support/api.js'
import { finalizeTournament, prepareTournament } from '../support/factories.js'

// Cancelar um jogo com motivo: não avança ninguém, tira da agenda, com resultado exige confirmar, e dá para reabrir.

interface M {
  id: string
  round: number
  position: number
  status: string
  cancelReason?: string | null
  registration1Id: string | null
  registration2Id: string | null
  nextMatchId: string | null
}

const matchesOf = (drawId: string) => api.get<M[]>(`/draws/${drawId}/matches`)
const win = [1, 2].map((setNumber) => ({ setNumber, score1: 21, score2: 0 }))

test.describe('cancelar jogo (API)', () => {
  test('jogo pendente: exige motivo, vira cancelado, não aceita resultado e reabre', async () => {
    const p = await prepareTournament({ athleteCount: 4, drawType: 'single_elimination', status: 'in_progress' })
    const first = (await matchesOf(p.draw.id)).find((m) => m.round === 2 && m.position === 1)!

    const noReason = await apiCall('POST', `/draws/matches/${first.id}/cancel`, { reason: ' ' })
    expect(noReason.status).toBe(400)

    const cancelled = await apiCall<{ match: M }>('POST', `/draws/matches/${first.id}/cancel`, { reason: 'Chuva na quadra 1' })
    expect(cancelled.status).toBe(200)
    const after = (await matchesOf(p.draw.id)).find((m) => m.id === first.id)!
    expect(after).toMatchObject({ status: 'cancelled', cancelReason: 'Chuva na quadra 1' })

    // Ninguém avança, e resultado não entra enquanto estiver cancelado.
    const refused = await apiCall<{ code?: string }>('POST', `/draws/matches/${first.id}/result`, { sets: win, status: 'completed' })
    expect(refused.status).toBe(409)
    expect(refused.body.code).toBe('MATCH_CANCELLED')
    const again = await apiCall<{ code?: string }>('POST', `/draws/matches/${first.id}/cancel`, { reason: 'de novo' })
    expect(again.body.code).toBe('ALREADY_CANCELLED')

    const reopened = await apiCall('POST', `/draws/matches/${first.id}/reopen`)
    expect(reopened.status).toBe(200)
    expect((await matchesOf(p.draw.id)).find((m) => m.id === first.id)).toMatchObject({ status: 'pending', cancelReason: null })
    expect((await apiCall<{ code?: string }>('POST', `/draws/matches/${first.id}/reopen`)).body.code).toBe('NOT_CANCELLED')
  })

  test('jogo com resultado: avisa antes, e ao confirmar apaga o resultado e o avanço do vencedor', async () => {
    const p = await prepareTournament({ athleteCount: 4, drawType: 'single_elimination', status: 'in_progress' })
    const list = await matchesOf(p.draw.id)
    const first = list.find((m) => m.round === 2 && m.position === 1)!
    await api.post(`/draws/matches/${first.id}/result`, { sets: win, status: 'completed' })
    const final = () => matchesOf(p.draw.id).then((l) => l.find((m) => m.id === first.nextMatchId)!)
    expect((await final()).registration1Id).toBe(first.registration1Id)

    const warn = await apiCall<{ code?: string; error: string }>('POST', `/draws/matches/${first.id}/cancel`, { reason: 'Atleta lesionado' })
    expect(warn.status).toBe(409)
    expect(warn.body.code).toBe('CANCEL_RESULT_CONFIRM_REQUIRED')
    expect(warn.body.error).toContain('apaga o placar')
    expect((await matchesOf(p.draw.id)).find((m) => m.id === first.id)!.status).toBe('completed') // nada mudou

    const done = await apiCall('POST', `/draws/matches/${first.id}/cancel`, { reason: 'Atleta lesionado', confirmResult: true })
    expect(done.status).toBe(200)
    expect((await matchesOf(p.draw.id)).find((m) => m.id === first.id)).toMatchObject({ status: 'cancelled', cancelReason: 'Atleta lesionado' })
    expect((await final()).registration1Id).toBeNull() // o vencedor saiu da final
  })

  test('jogo cancelado não impede encerrar o torneio', async () => {
    const p = await prepareTournament({ athleteCount: 3, drawType: 'round_robin', status: 'in_progress' })
    const list = await matchesOf(p.draw.id)
    expect(list).toHaveLength(3)
    for (const m of list.slice(0, 2)) await api.post(`/draws/matches/${m.id}/result`, { sets: win, status: 'completed' })
    await api.post(`/draws/matches/${list[2]!.id}/cancel`, { reason: 'Atleta desistiu antes do jogo' })
    await finalizeTournament(p.tournament.id) // um jogo cancelado não conta como pendência
  })
})

test.describe('cancelar jogo (interface)', () => {
  test('o admin cancela um jogo com motivo pelo diálogo e reabre', async ({ page }) => {
    const p = await prepareTournament({ athleteCount: 4, drawType: 'single_elimination', status: 'in_progress' })
    await page.goto(`${PROFILE_PATH}/admin/tournaments/${p.tournament.id}`)
    await page.getByRole('tab', { name: 'Chaveamento' }).click()
    await page.getByRole('button', { name: /Partida 1|semifinal/i }).first().click()
    const dialog = page.getByRole('dialog')
    await dialog.getByRole('button', { name: 'Cancelar jogo…' }).click()
    const confirm = dialog.getByRole('button', { name: 'Cancelar jogo', exact: true })
    await expect(confirm).toBeDisabled()
    await dialog.getByLabel('Motivo do cancelamento').fill('Chuva forte')
    await confirm.click()
    await expect(dialog).toBeHidden()
    await expect(page.getByText('Cancelado').first()).toBeVisible()
    await expect(page.getByText('Chuva forte').first()).toBeVisible()

    await page.getByRole('button', { name: /Partida 1|semifinal/i }).first().click()
    await expect(page.getByRole('dialog').getByText('Jogo cancelado.')).toBeVisible()
    await page.getByRole('dialog').getByRole('button', { name: 'Reabrir jogo' }).click()
    await expect(page.getByRole('dialog')).toBeHidden()
    await expect(page.getByText('Chuva forte')).toHaveCount(0)
  })
})
