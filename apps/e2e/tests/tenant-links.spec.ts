import { expect, test } from '@playwright/test'
import { apiCall } from '../support/api.js'
import {
  acceptTenantLink,
  createTenant,
  createTournament,
  proposeTenantLink,
  revokeTenantLink,
  uniqueTag,
} from '../support/factories.js'

// Vínculos entre perfis (Fase C1): proposta, aceite, torneios do filho na home do pai e regras da API.
// Cada teste cria os próprios perfis (pai e filho), sem depender do perfil padrão.

interface Code {
  code?: string
}

test('o pai propõe pela tela e o filho aceita', async ({ page }) => {
  const parent = await createTenant()
  const child = await createTenant()

  await page.goto(`/p/${parent.slug}/admin/perfil`)
  await page.getByRole('button', { name: 'Vincular perfil filho' }).click()
  const dialog = page.getByRole('dialog', { name: 'Vincular perfil filho' })
  await dialog.getByRole('combobox', { name: /Perfil filho/ }).click()
  await page.getByRole('option', { name: child.name }).click()
  await dialog.getByRole('button', { name: 'Enviar pedido' }).click()
  await expect(dialog).toBeHidden()
  await expect(page.getByRole('region', { name: 'Perfis filhos' }).getByText(child.name)).toBeVisible()
  await expect(page.getByText('Aguardando aceite')).toBeVisible()

  await page.goto(`/p/${child.slug}/admin/perfil`)
  const received = page.getByRole('region', { name: 'Pedidos recebidos' })
  await expect(received.getByText(new RegExp(parent.name))).toBeVisible()
  await received.getByRole('button', { name: 'Aceitar' }).click()
  await expect(page.getByRole('region', { name: 'Perfis pai' }).getByText(parent.name)).toBeVisible()
  await expect(received.getByText('Nenhum pedido recebido.')).toBeVisible()
})

test('a home do pai lista o torneio aberto do filho, não o rascunho, e para após revogar', async ({ page }) => {
  const parent = await createTenant()
  const child = await createTenant()
  const open = await createTournament({ tenant: child.slug, status: 'registration_open', name: `Aberto do Filho ${uniqueTag()}` })
  const draft = await createTournament({ tenant: child.slug, name: `Rascunho do Filho ${uniqueTag()}` })
  const link = await proposeTenantLink(parent.slug, child.id)
  await acceptTenantLink(child.slug, link.id)

  await page.goto(`/p/${parent.slug}`)
  const card = page.getByRole('link', { name: new RegExp(open.name) })
  await expect(card).toHaveAttribute('href', `/p/${child.slug}/t/${open.slug}`)
  await expect(card.getByText(child.name)).toBeVisible()
  await expect(page.getByText(draft.name)).toHaveCount(0)

  await revokeTenantLink(parent.slug, link.id)
  await page.goto(`/p/${parent.slug}`)
  await expect(page.getByText(open.name)).toHaveCount(0)
})

test.describe('regras da API', () => {
  test('ciclo, duplicado, aceite pelo lado errado e o próprio perfil', async () => {
    const a = await createTenant()
    const b = await createTenant()
    const link = await proposeTenantLink(a.slug, b.id)

    const cycle = await apiCall<Code>('POST', '/tenant-links', { childTenantId: a.id }, { tenant: b.slug })
    expect(cycle.status).toBe(409)
    expect(cycle.body.code).toBe('TENANT_LINK_CYCLE')

    const again = await apiCall<Code>('POST', '/tenant-links', { childTenantId: b.id }, { tenant: a.slug })
    expect(again.status).toBe(409)
    expect(again.body.code).toBe('TENANT_LINK_EXISTS')

    const byParent = await apiCall<Code>('POST', `/tenant-links/${link.id}/accept`, undefined, { tenant: a.slug })
    expect(byParent.status).toBe(404)
    expect(byParent.body.code).toBe('TENANT_LINK_NOT_FOUND')

    const self = await apiCall<Code>('POST', '/tenant-links', { childTenantId: a.id }, { tenant: a.slug })
    expect(self.status).toBe(409)
    expect(self.body.code).toBe('TENANT_LINK_CYCLE')
  })

  test('torneio do filho continua TENANT_MISMATCH com X-Tenant do pai; children=true exige public=true', async () => {
    const parent = await createTenant()
    const child = await createTenant()
    const tournament = await createTournament({ tenant: child.slug, status: 'registration_open' })
    await acceptTenantLink(child.slug, (await proposeTenantLink(parent.slug, child.id)).id)

    const mismatch = await apiCall<Code>('GET', `/tournaments/${tournament.id}`, undefined, { tenant: parent.slug })
    expect(mismatch.status).toBe(404)
    expect(mismatch.body.code).toBe('TENANT_MISMATCH')

    const noPublic = await apiCall('GET', '/tournaments?children=true', undefined, { tenant: parent.slug })
    expect(noPublic.status).toBe(400)
  })
})
