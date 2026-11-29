import { describe, expect, it } from 'vitest'
import { decideRequestTenant, isTenantVisible, pathResourceRefs } from './tenant-scope.js'

describe('pathResourceRefs', () => {
  it(':id decide o tipo pelo primeiro segmento', () => {
    expect(pathResourceRefs('/tournaments/:id/categories', { id: 't1' })).toEqual([{ kind: 'tournament', id: 't1' }])
    expect(pathResourceRefs('/athletes/:id', { id: 'a1' })).toEqual([{ kind: 'athlete', id: 'a1' }])
    expect(pathResourceRefs('/clubs/:id', { id: 'c1' })).toEqual([{ kind: 'club', id: 'c1' }])
    expect(pathResourceRefs('/pairs/:id', { id: 'p1' })).toEqual([{ kind: 'pair', id: 'p1' }])
    expect(pathResourceRefs('/affiliations/:id', { id: 'f1' })).toEqual([{ kind: 'affiliation', id: 'f1' }])
  })

  it('cada parâmetro nomeado vira o tipo certo', () => {
    expect(pathResourceRefs('/tournaments/categories/:categoryId/register', { categoryId: 'c1' })).toEqual([{ kind: 'category', id: 'c1' }])
    expect(pathResourceRefs('/x/:tournamentId', { tournamentId: 't1' })).toEqual([{ kind: 'tournament', id: 't1' }])
    expect(pathResourceRefs('/x/:drawId', { drawId: 'd1' })).toEqual([{ kind: 'draw', id: 'd1' }])
    expect(pathResourceRefs('/draws/matches/:matchId/result', { matchId: 'm1' })).toEqual([{ kind: 'match', id: 'm1' }])
    expect(pathResourceRefs('/x/:registrationId', { registrationId: 'r1' })).toEqual([{ kind: 'registration', id: 'r1' }])
    expect(pathResourceRefs('/x/:rankingId', { rankingId: 'k1' })).toEqual([{ kind: 'ranking', id: 'k1' }])
    expect(pathResourceRefs('/athletes/:athleteId/affiliations', { athleteId: 'a1' })).toEqual([{ kind: 'athlete', id: 'a1' }])
  })

  it('rota com dois parâmetros devolve os dois, na ordem do caminho', () => {
    expect(pathResourceRefs('/rankings/:rankingId/point-rules/:ruleId', { rankingId: 'k1', ruleId: 'u1' })).toEqual([
      { kind: 'ranking', id: 'k1' },
      { kind: 'pointRule', id: 'u1' },
    ])
    expect(pathResourceRefs('/athletes/:id/head-to-head/:opponentId', { id: 'a1', opponentId: 'a2' })).toEqual([
      { kind: 'athlete', id: 'a1' },
      { kind: 'athlete', id: 'a2' },
    ])
  })

  it(':slug e :clubSlug não geram referência', () => {
    expect(pathResourceRefs('/tournaments/by-slug/:slug', { slug: 'copa' })).toEqual([])
    expect(pathResourceRefs('/clubs/by-slug/:clubSlug', { clubSlug: 'clube' })).toEqual([])
  })

  it('rotas globais e sem parâmetro dão []', () => {
    expect(pathResourceRefs('/health', {})).toEqual([])
    expect(pathResourceRefs('/tenants', {})).toEqual([])
    expect(pathResourceRefs('/tenants/:id', { id: 't1' })).toEqual([])
    expect(pathResourceRefs('/tenants/:id/pin', { id: 't1' })).toEqual([])
    expect(pathResourceRefs('/admin/session', {})).toEqual([])
    expect(pathResourceRefs('/admin/master-session', {})).toEqual([])
    expect(pathResourceRefs('/athletes', {})).toEqual([])
  })

  it('parâmetro desconhecido lança erro', () => {
    expect(() => pathResourceRefs('/x/:foo', { foo: '1' })).toThrow()
  })

  it(':id em primeiro segmento desconhecido lança erro', () => {
    expect(() => pathResourceRefs('/widgets/:id', { id: '1' })).toThrow()
  })
})

describe('decideRequestTenant', () => {
  const defaultTenantId = 'default'

  it('com cabeçalho e donos iguais a ele, usa o cabeçalho', () => {
    expect(decideRequestTenant({ headerTenantId: 'A', ownerTenantIds: ['A', 'A'], defaultTenantId })).toEqual({ ok: true, tenantId: 'A' })
  })

  it('com cabeçalho e sem donos, usa o cabeçalho', () => {
    expect(decideRequestTenant({ headerTenantId: 'A', ownerTenantIds: [], defaultTenantId })).toEqual({ ok: true, tenantId: 'A' })
  })

  it('com cabeçalho e algum dono diferente, TENANT_MISMATCH', () => {
    expect(decideRequestTenant({ headerTenantId: 'A', ownerTenantIds: ['A', 'B'], defaultTenantId })).toEqual({ ok: false, code: 'TENANT_MISMATCH' })
    expect(decideRequestTenant({ headerTenantId: 'A', ownerTenantIds: ['B'], defaultTenantId })).toEqual({ ok: false, code: 'TENANT_MISMATCH' })
  })

  it('sem cabeçalho e donos iguais, o tenant é o dono', () => {
    expect(decideRequestTenant({ headerTenantId: null, ownerTenantIds: ['B', 'B'], defaultTenantId })).toEqual({ ok: true, tenantId: 'B' })
  })

  it('sem cabeçalho e donos diferentes, TENANT_MISMATCH', () => {
    expect(decideRequestTenant({ headerTenantId: null, ownerTenantIds: ['A', 'B'], defaultTenantId })).toEqual({ ok: false, code: 'TENANT_MISMATCH' })
  })

  it('sem cabeçalho e sem donos, usa o padrão', () => {
    expect(decideRequestTenant({ headerTenantId: null, ownerTenantIds: [], defaultTenantId })).toEqual({ ok: true, tenantId: 'default' })
  })
})

describe('isTenantVisible', () => {
  it('visível só quando o dono é o tenant da requisição, em qualquer método', () => {
    for (const method of ['GET', 'POST', 'PUT', 'DELETE']) {
      expect(isTenantVisible('A', 'A', method)).toBe(true)
      expect(isTenantVisible('A', 'B', method)).toBe(false)
    }
  })
})
