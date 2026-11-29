import Fastify from 'fastify'
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { registerErrorHandling } from '../http/errors.js'
import { hashPin } from '../domain/pin-hash.js'
import { adminGuardHook, adminSessionRoutes, configureAdminPin } from './admin-guard.js'
import { requestTenant, tenantScopeHook } from './tenant-scope.js'

// Hook de tenant e guard pela pilha HTTP, com perfis e donos falsos: sem banco.
// Perfil A (fpb-sp) sem PIN próprio; perfil B (cbb-br) com PIN próprio. O clube c-b é do B.

type Tenant = { id: string; slug: string; pinHash: string | null }

const MASTER_PIN = '13579024'
const PIN_B = 'outro-pin-456'
const OWNERS: Record<string, string[]> = { 'club:c-a': ['ta'], 'club:c-b': ['tb'] }

let tenantsById: Map<string, Tenant>
const directory = {
  bySlug: async (slug: string) => [...tenantsById.values()].find((t) => t.slug === slug) ?? null,
  byId: async (id: string) => tenantsById.get(id) ?? null,
  defaultTenant: async () => tenantsById.get('ta') ?? null,
}
const owners = async (refs: { kind: string; id: string }[]) => refs.flatMap((r) => OWNERS[`${r.kind}:${r.id}`] ?? [])

let hashB = ''

beforeAll(async () => {
  hashB = await hashPin(PIN_B)
})

beforeEach(() => {
  tenantsById = new Map<string, Tenant>([
    ['ta', { id: 'ta', slug: 'fpb-sp', pinHash: null }],
    ['tb', { id: 'tb', slug: 'cbb-br', pinHash: hashB }],
  ])
  configureAdminPin(MASTER_PIN, 'segredo-de-teste-com-mais-de-32-caracteres')
})

afterEach(() => {
  configureAdminPin(undefined)
})

async function buildApp() {
  const app = Fastify()
  registerErrorHandling(app)
  app.addHook('onRequest', tenantScopeHook({ directory, owners }))
  app.addHook('onRequest', adminGuardHook)
  await app.register(adminSessionRoutes)
  app.get('/publico', async (request) => ({ slug: requestTenant(request).slug }))
  app.get('/clubs/:id', async (request) => ({ slug: requestTenant(request).slug }))
  app.put('/clubs/:id', async () => ({ ok: true }))
  app.post('/tenants', async (_request, reply) => reply.status(201).send({ ok: true }))
  app.delete('/tenants/:id', async (_request, reply) => reply.status(204).send())
  return app
}

async function login(app: Awaited<ReturnType<typeof buildApp>>, slug: string, pin: string): Promise<string> {
  const res = await app.inject({ method: 'POST', url: '/admin/session', headers: { 'x-tenant': slug }, payload: { pin } })
  expect(res.statusCode).toBe(200)
  return `Bearer ${(res.json() as { token: string }).token}`
}

describe('X-Tenant e dono do recurso', () => {
  it('slug desconhecido é 404 TENANT_NOT_FOUND', async () => {
    const app = await buildApp()
    const res = await app.inject({ method: 'GET', url: '/publico', headers: { 'x-tenant': 'nao-existe' } })
    expect(res.statusCode).toBe(404)
    expect(res.json().code).toBe('TENANT_NOT_FOUND')
  })

  it('recurso do perfil B com X-Tenant do perfil A é 404 TENANT_MISMATCH', async () => {
    const app = await buildApp()
    const res = await app.inject({ method: 'GET', url: '/clubs/c-b', headers: { 'x-tenant': 'fpb-sp' } })
    expect(res.statusCode).toBe(404)
    expect(res.json().code).toBe('TENANT_MISMATCH')
  })

  it('sem cabeçalho, o perfil da requisição é o dono do recurso', async () => {
    const app = await buildApp()
    const res = await app.inject({ method: 'GET', url: '/clubs/c-b' })
    expect(res.json()).toEqual({ slug: 'cbb-br' })
  })

  it('sem cabeçalho e sem recurso, vale o perfil padrão', async () => {
    const app = await buildApp()
    const res = await app.inject({ method: 'GET', url: '/publico' })
    expect(res.json()).toEqual({ slug: 'fpb-sp' })
  })

  it('X-Tenant igual ao do dono passa', async () => {
    const app = await buildApp()
    const res = await app.inject({ method: 'GET', url: '/clubs/c-b', headers: { 'x-tenant': 'cbb-br' } })
    expect(res.json()).toEqual({ slug: 'cbb-br' })
  })
})

describe('escrita por perfil', () => {
  it('token do perfil A não escreve no perfil B (sem cabeçalho, o dono manda)', async () => {
    const app = await buildApp()
    const authorization = await login(app, 'fpb-sp', MASTER_PIN)
    const res = await app.inject({ method: 'PUT', url: '/clubs/c-b', headers: { authorization } })
    expect(res.statusCode).toBe(403)
    expect(res.json().code).toBe('ADMIN_MODE_DISABLED')
  })

  it('token do perfil B escreve no perfil B, e troca de PIN derruba a sessão', async () => {
    const app = await buildApp()
    const authorization = await login(app, 'cbb-br', PIN_B)
    expect((await app.inject({ method: 'PUT', url: '/clubs/c-b', headers: { authorization } })).statusCode).toBe(200)

    tenantsById.set('tb', { id: 'tb', slug: 'cbb-br', pinHash: await hashPin('novo-pin-789') })
    expect((await app.inject({ method: 'PUT', url: '/clubs/c-b', headers: { authorization } })).statusCode).toBe(403)
  })

  it('perfil sem PIN próprio aceita o PIN mestre no login; perfil com PIN próprio não', async () => {
    const app = await buildApp()
    expect((await app.inject({ method: 'POST', url: '/admin/session', headers: { 'x-tenant': 'fpb-sp' }, payload: { pin: MASTER_PIN } })).statusCode).toBe(200)
    const denied = await app.inject({ method: 'POST', url: '/admin/session', headers: { 'x-tenant': 'cbb-br' }, payload: { pin: MASTER_PIN } })
    expect(denied.statusCode).toBe(401)
    expect(denied.json().code).toBe('INVALID_PIN')
  })
})

describe('perfis e PIN mestre', () => {
  it('só o token mestre cria perfil; token de perfil recebe 403 MASTER_SESSION_REQUIRED', async () => {
    const app = await buildApp()
    expect((await app.inject({ method: 'POST', url: '/tenants', payload: {} })).json().code).toBe('MASTER_SESSION_REQUIRED')

    const profileToken = await login(app, 'fpb-sp', MASTER_PIN)
    const denied = await app.inject({ method: 'POST', url: '/tenants', headers: { authorization: profileToken } })
    expect(denied.statusCode).toBe(403)
    expect(denied.json().code).toBe('MASTER_SESSION_REQUIRED')

    const master = await app.inject({ method: 'POST', url: '/admin/master-session', payload: { pin: MASTER_PIN } })
    const masterToken = `Bearer ${(master.json() as { token: string }).token}`
    const created = await app.inject({ method: 'POST', url: '/tenants', headers: { authorization: masterToken } })
    expect(created.statusCode).toBe(201)
  })

  it('escrita em /tenants fora da lista mestre é recusada, até com o token mestre', async () => {
    const app = await buildApp()
    const master = await app.inject({ method: 'POST', url: '/admin/master-session', payload: { pin: MASTER_PIN } })
    const authorization = `Bearer ${(master.json() as { token: string }).token}`
    const res = await app.inject({ method: 'DELETE', url: '/tenants/:id', headers: { authorization } })
    expect(res.statusCode).toBe(403)
    expect(res.json().code).toBe('TENANT_WRITE_FORBIDDEN')
  })
})
