import { expect, test } from '@playwright/test'
import { PROFILE_PATH } from '../support/env.js'
import { expectNoViolations } from '../support/axe.js'
import { createCategory, createTournament } from '../support/factories.js'

// Vagas de outra categoria pelo admin: configurar no diálogo de edição, ver na lista e na aba Inscrições.

test('reserva vaga de campeão pelo diálogo de edição da categoria', async ({ page }) => {
  const tournament = await createTournament({ status: 'in_progress' })
  // O destino vem primeiro: é a categoria selecionada por padrão na aba Inscrições.
  await createCategory(tournament.id, { name: 'Simples Masculino Destino', discipline: 'MS' })
  await createCategory(tournament.id, { name: 'Simples Masculino Origem', discipline: 'MS' })

  await page.goto(`${PROFILE_PATH}/admin/tournaments/${tournament.id}`)
  await page.getByRole('tab', { name: 'Configurações' }).click()
  await page.getByRole('button', { name: 'Editar Simples Masculino Destino' }).click()

  const dialog = page.getByRole('dialog', { name: 'Editar categoria' })
  await dialog.getByLabel('Reservar vagas para colocados de outra categoria').check()
  await dialog.getByLabel('Categoria de origem').selectOption({ label: 'Simples Masculino Origem' })
  await dialog.getByLabel('Quantas vagas').selectOption('1')
  await expectNoViolations(page, 'diálogo de vagas de outra categoria', { include: '[role="dialog"]' })
  await dialog.getByRole('button', { name: 'Salvar categoria' }).click()
  await expect(dialog).toBeHidden()

  const row = page.getByRole('listitem').filter({ hasText: 'Simples Masculino Destino' })
  await expect(row).toContainText('Vagas: Campeão de Simples Masculino Origem')

  await page.getByRole('tab', { name: 'Inscrições' }).click()
  const slots = page.getByRole('region', { name: 'Vagas de outra categoria' })
  await expect(slots).toContainText('Campeão de Simples Masculino Origem')
  await expect(slots).toContainText('A definir')
})
