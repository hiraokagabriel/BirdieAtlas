import { expect, test } from '@playwright/test'
import { api, apiCall } from '../support/api.js'
import { TENANT_SLUG } from '../support/env.js'
import {
  createAthlete,
  createCategory,
  createTenant,
  createTournament,
  uniqueTag,
  type Athlete,
  type Category,
  type Tenant,
  type Tournament,
} from '../support/factories.js'

// Perfis (tenants) pela API: isolamento por X-Tenant, TENANT_NOT_FOUND e TENANT_MISMATCH.
// O perfil A é o padrão da API (DEFAULT_TENANT_SLUG); o perfil B é criado aqui.

interface Page<T> {
  data: T[]
}

let tenantB: Tenant
let sharedSlug: string
let tournamentA: Tournament
let tournamentB: Tournament
let onlyBSlug: string
let tournamentOnlyB: Tournament
let categoryA: Category
let athleteB: Athlete
const slugA = TENANT_SLUG

test.beforeAll(async () => {
  tenantB = await createTenant()
  sharedSlug = `torneio-comum-${uniqueTag()}`
  tournamentA = await createTournament({ slug: sharedSlug })
  tournamentB = await createTournament({ slug: sharedSlug, tenant: tenantB.slug })

  onlyBSlug = `torneio-so-b-${uniqueTag()}`
  tournamentOnlyB = await createTournament({ slug: onlyBSlug, tenant: tenantB.slug })

  categoryA = await createCategory(tournamentA.id)
  athleteB = await createAthlete({ tenant: tenantB.slug })
})

test('perfil B é criado, aparece por slug e a lista nunca expõe adminPinHash', async () => {
  const bySlug = await api.get<{ id: string; slug: string }>(`/tenants/by-slug/${tenantB.slug}`)
  expect(bySlug.id).toBe(tenantB.id)

  const list = await api.get<Page<Record<string, unknown>>>('/tenants?limit=100')
  expect(list.data.length).toBeGreaterThan(0)
  for (const item of list.data) expect(item).not.toHaveProperty('adminPinHash')
  expect(JSON.stringify(bySlug)).not.toContain('adminPinHash')
})

test('o mesmo slug de torneio existe em A e em B', () => {
  expect(tournamentA.id).not.toBe(tournamentB.id)
  expect(tournamentA.slug).toBe(sharedSlug)
  expect(tournamentB.slug).toBe(sharedSlug)
})

test('torneio só de B: 404 com X-Tenant A e sem cabeçalho, 200 com X-Tenant B', async () => {
  const path = `/tournaments/by-slug/${onlyBSlug}`
  expect((await apiCall('GET', path, undefined, { tenant: slugA })).status).toBe(404)
  expect((await apiCall('GET', path)).status).toBe(404)
  const ok = await apiCall<{ id: string }>('GET', path, undefined, { tenant: tenantB.slug })
  expect(ok.status).toBe(200)
  expect(ok.body.id).toBe(tournamentOnlyB.id)
})

test('recurso de B com X-Tenant A dá TENANT_MISMATCH; sem cabeçalho o dono vale', async () => {
  const path = `/tournaments/${tournamentB.id}`
  const mismatch = await apiCall<{ code?: string }>('GET', path, undefined, { tenant: slugA })
  expect(mismatch.status).toBe(404)
  expect(mismatch.body.code).toBe('TENANT_MISMATCH')

  expect((await apiCall('GET', path)).status).toBe(200)
})

test('X-Tenant inexistente dá TENANT_NOT_FOUND', async () => {
  const res = await apiCall<{ code?: string }>('GET', '/tournaments', undefined, { tenant: `nao-existe-${uniqueTag()}` })
  expect(res.status).toBe(404)
  expect(res.body.code).toBe('TENANT_NOT_FOUND')
})

test('busca de atletas é isolada por perfil', async () => {
  const path = `/athletes/search?q=${encodeURIComponent(athleteB.name)}`
  const fromA = await apiCall<Page<{ id: string }>>('GET', path, undefined, { tenant: slugA })
  expect(fromA.status).toBe(200)
  expect(fromA.body.data.map((a) => a.id)).not.toContain(athleteB.id)

  const fromB = await apiCall<Page<{ id: string }>>('GET', path, undefined, { tenant: tenantB.slug })
  expect(fromB.status).toBe(200)
  expect(fromB.body.data.map((a) => a.id)).toContain(athleteB.id)
})

test('inscrever atleta de B em categoria de A dá ATHLETE_NOT_FOUND', async () => {
  const res = await apiCall<{ code?: string }>(
    'POST',
    `/tournaments/categories/${categoryA.id}/register`,
    { athleteId: athleteB.id },
    { tenant: slugA },
  )
  expect(res.status).toBe(404)
  expect(res.body.code).toBe('ATHLETE_NOT_FOUND')
})

test('PIN do perfil troca (2xx) e DELETE do perfil não existe', async () => {
  const pin = await apiCall('PUT', `/tenants/${tenantB.id}/pin`, { pin: 'novo-pin-12345' })
  expect(pin.status).toBeGreaterThanOrEqual(200)
  expect(pin.status).toBeLessThan(300)

  const del = await apiCall('DELETE', `/tenants/${tenantB.id}`)
  test.info().annotations.push({ type: 'DELETE /tenants/:id', description: String(del.status) })
  expect([404, 405]).toContain(del.status)
})
