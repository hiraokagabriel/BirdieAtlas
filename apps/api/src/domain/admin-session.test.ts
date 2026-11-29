import { beforeAll, describe, expect, it } from 'vitest'
import {
  ADMIN_SESSION_TTL_MS, AdminSessions, MAX_FAILED_PIN_ATTEMPTS, MASTER_SESSION_TTL_MS, PIN_LOCKOUT_MS, bearerToken, parseAdminPin,
} from './admin-session.js'
import { hashPin } from './pin-hash.js'

const MASTER = '24681012'
const PIN_A = '11112222'
const PIN_B = '33334444'

function clock(start = 1_000_000) {
  let t = start
  return { now: () => t, advance: (ms: number) => { t += ms } }
}

let hashA: string
let hashB: string
beforeAll(async () => {
  hashA = await hashPin(PIN_A)
  hashB = await hashPin(PIN_B)
})

const tenantA = () => ({ id: 'tenant-a', pinHash: hashA })
const tenantB = () => ({ id: 'tenant-b', pinHash: hashB })
const tenantOpen = () => ({ id: 'tenant-open', pinHash: null })

async function loginToken(s: AdminSessions, pin: string, tenant: { id: string; pinHash: string | null }, clientKey = 'ip') {
  const r = await s.login(pin, clientKey, tenant)
  if (!r.ok) throw new Error('login falhou')
  return r.token
}

describe('parseAdminPin', () => {
  it('vazio ou ausente desliga o modo PIN', () => {
    expect(parseAdminPin(undefined)).toBeNull()
    expect(parseAdminPin('  ')).toBeNull()
  })
  it('curto demais impede a API de subir', () => {
    expect(() => parseAdminPin('1234567')).toThrow(/8 caracteres/)
  })
  it('aceita 8 ou mais, sem espaços nas pontas', () => {
    expect(parseAdminPin(' 12345678 ')).toBe('12345678')
  })
})

describe('login por perfil', () => {
  it('PIN do perfil gera token válido para ele; errado não', async () => {
    const s = new AdminSessions(MASTER)
    expect(await s.login('00000000', 'ip', tenantA())).toEqual({ ok: false, reason: 'invalid_pin' })
    const ok = await s.login(PIN_A, 'ip', tenantA())
    expect(ok.ok).toBe(true)
    if (ok.ok) {
      expect(s.isValidFor(ok.token, tenantA())).toBe(true)
      expect(ok.expiresAt).toBeInstanceOf(Date)
    }
    expect(s.isValidFor('outro', tenantA())).toBe(false)
    expect(s.isValidFor(null, tenantA())).toBe(false)
  })

  it('o PIN mestre NÃO abre perfil com PIN próprio', async () => {
    const s = new AdminSessions(MASTER)
    expect(await s.login(MASTER, 'ip', tenantA())).toEqual({ ok: false, reason: 'invalid_pin' })
  })

  it('o PIN mestre abre perfil sem PIN próprio', async () => {
    const s = new AdminSessions(MASTER)
    const token = await loginToken(s, MASTER, tenantOpen())
    expect(s.isValidFor(token, tenantOpen())).toBe(true)
  })

  it('perfil sem PIN próprio recusa PIN que não é o mestre', async () => {
    const s = new AdminSessions(MASTER)
    expect(await s.login(PIN_A, 'ip', tenantOpen())).toEqual({ ok: false, reason: 'invalid_pin' })
  })

  it('sem PIN mestre e sem PIN do perfil, nenhum PIN abre', async () => {
    const s = new AdminSessions(null)
    expect(await s.login(MASTER, 'ip', tenantOpen())).toEqual({ ok: false, reason: 'invalid_pin' })
  })

  it('a sessão expira em 12 horas', async () => {
    const c = clock()
    const s = new AdminSessions(MASTER, c.now)
    const token = await loginToken(s, PIN_A, tenantA())
    c.advance(ADMIN_SESSION_TTL_MS - 1)
    expect(s.isValidFor(token, tenantA())).toBe(true)
    c.advance(1)
    expect(s.isValidFor(token, tenantA())).toBe(false)
  })

  it('expiresAt do login é agora + 12 horas', async () => {
    const c = clock()
    const r = await new AdminSessions(MASTER, c.now).login(PIN_A, 'ip', tenantA())
    if (!r.ok) throw new Error('login falhou')
    expect(r.expiresAt.getTime()).toBe(c.now() + ADMIN_SESSION_TTL_MS)
  })

  it('sair revoga o token', async () => {
    const s = new AdminSessions(MASTER)
    const token = await loginToken(s, PIN_A, tenantA())
    s.revoke(token, tenantA())
    expect(s.isValidFor(token, tenantA())).toBe(false)
  })
})

describe('isolamento entre perfis', () => {
  it('token do perfil A não vale no perfil B', async () => {
    const s = new AdminSessions(MASTER, Date.now, 'segredo')
    const token = await loginToken(s, PIN_A, tenantA())
    expect(s.isValidFor(token, tenantB())).toBe(false)
  })

  it('token do perfil A não vale em perfil sem PIN', async () => {
    const s = new AdminSessions(MASTER, Date.now, 'segredo')
    const token = await loginToken(s, PIN_A, tenantA())
    expect(s.isValidFor(token, tenantOpen())).toBe(false)
  })

  it('trocar o pinHash do perfil invalida o token', async () => {
    const s = new AdminSessions(MASTER, Date.now, 'segredo')
    const token = await loginToken(s, PIN_A, tenantA())
    expect(s.isValidFor(token, { id: 'tenant-a', pinHash: await hashPin('55556666') })).toBe(false)
    expect(s.isValidFor(token, { id: 'tenant-a', pinHash: null })).toBe(false)
  })

  it('o mesmo pinHash com o mesmo id continua válido (ex.: cache recarregado)', async () => {
    const s = new AdminSessions(MASTER, Date.now, 'segredo')
    const token = await loginToken(s, PIN_A, tenantA())
    expect(s.isValidFor(token, { id: 'tenant-a', pinHash: hashA })).toBe(true)
  })

  it('token de perfil sem PIN deixa de valer quando o perfil ganha PIN', async () => {
    const s = new AdminSessions(MASTER, Date.now, 'segredo')
    const token = await loginToken(s, MASTER, tenantOpen())
    expect(s.isValidFor(token, { id: 'tenant-open', pinHash: hashA })).toBe(false)
  })
})

describe('bloqueio por chave', () => {
  it('5 erros seguidos bloqueiam a chave por 1 minuto, até com o PIN certo', async () => {
    const c = clock()
    const s = new AdminSessions(MASTER, c.now)
    for (let i = 1; i < MAX_FAILED_PIN_ATTEMPTS; i++) expect((await s.login('00000000', 'A:ip', tenantA())).ok).toBe(false)
    expect(await s.login('00000000', 'A:ip', tenantA())).toEqual({ ok: false, reason: 'locked', retryAfterMs: PIN_LOCKOUT_MS })
    expect(await s.login(PIN_A, 'A:ip', tenantA())).toMatchObject({ ok: false, reason: 'locked' })
    c.advance(PIN_LOCKOUT_MS)
    expect((await s.login(PIN_A, 'A:ip', tenantA())).ok).toBe(true)
  })

  it('5 erros com a chave A:ip não bloqueiam B:ip', async () => {
    const s = new AdminSessions(MASTER)
    for (let i = 0; i < MAX_FAILED_PIN_ATTEMPTS; i++) await s.login('00000000', 'A:ip', tenantA())
    expect(await s.login(PIN_A, 'A:ip', tenantA())).toMatchObject({ ok: false, reason: 'locked' })
    expect((await s.login(PIN_B, 'B:ip', tenantB())).ok).toBe(true)
  })

  it('acerto zera a contagem de erros', async () => {
    const s = new AdminSessions(MASTER)
    for (let i = 1; i < MAX_FAILED_PIN_ATTEMPTS; i++) await s.login('00000000', 'A:ip', tenantA())
    expect((await s.login(PIN_A, 'A:ip', tenantA())).ok).toBe(true)
    expect(await s.login('00000000', 'A:ip', tenantA())).toEqual({ ok: false, reason: 'invalid_pin' })
  })
})

describe('sessão mestre', () => {
  it('PIN mestre certo gera token mestre; errado não', async () => {
    const s = new AdminSessions(MASTER)
    expect(await s.loginMaster('00000000', 'master:ip')).toEqual({ ok: false, reason: 'invalid_pin' })
    const ok = await s.loginMaster(MASTER, 'master:ip')
    expect(ok.ok).toBe(true)
    if (ok.ok) expect(s.isMaster(ok.token)).toBe(true)
    expect(s.isMaster('outro')).toBe(false)
    expect(s.isMaster(null)).toBe(false)
  })

  it('sem PIN mestre configurado, loginMaster recusa', async () => {
    expect(await new AdminSessions(null).loginMaster(MASTER, 'master:ip')).toEqual({ ok: false, reason: 'invalid_pin' })
  })

  it('o token mestre vale 15 minutos', async () => {
    const c = clock()
    const s = new AdminSessions(MASTER, c.now)
    const r = await s.loginMaster(MASTER, 'master:ip')
    if (!r.ok) throw new Error('login falhou')
    expect(MASTER_SESSION_TTL_MS).toBe(15 * 60 * 1000)
    expect(r.expiresAt.getTime()).toBe(c.now() + MASTER_SESSION_TTL_MS)
    c.advance(MASTER_SESSION_TTL_MS - 1)
    expect(s.isMaster(r.token)).toBe(true)
    c.advance(1)
    expect(s.isMaster(r.token)).toBe(false)
  })

  it('token mestre não vale em perfil com PIN próprio', async () => {
    const s = new AdminSessions(MASTER)
    const r = await s.loginMaster(MASTER, 'master:ip')
    if (!r.ok) throw new Error('login falhou')
    expect(s.isValidFor(r.token, tenantA())).toBe(false)
  })

  it('token mestre vale em perfil sem PIN próprio', async () => {
    const s = new AdminSessions(MASTER)
    const r = await s.loginMaster(MASTER, 'master:ip')
    if (!r.ok) throw new Error('login falhou')
    expect(s.isValidFor(r.token, tenantOpen())).toBe(true)
  })

  it('token de perfil não é mestre', async () => {
    const s = new AdminSessions(MASTER)
    expect(s.isMaster(await loginToken(s, PIN_A, tenantA()))).toBe(false)
  })

  it('5 erros bloqueiam master:ip, sem afetar o login de perfil do mesmo IP', async () => {
    const s = new AdminSessions(MASTER)
    for (let i = 0; i < MAX_FAILED_PIN_ATTEMPTS; i++) await s.loginMaster('00000000', 'master:ip')
    expect(await s.loginMaster(MASTER, 'master:ip')).toMatchObject({ ok: false, reason: 'locked' })
    expect((await s.login(PIN_A, 'tenant-a:ip', tenantA())).ok).toBe(true)
  })

  it('revoke derruba o token mestre', async () => {
    const s = new AdminSessions(MASTER)
    const r = await s.loginMaster(MASTER, 'master:ip')
    if (!r.ok) throw new Error('login falhou')
    s.revoke(r.token, null)
    expect(s.isMaster(r.token)).toBe(false)
  })
})

describe('bearerToken', () => {
  it('lê o token do cabeçalho Authorization', () => {
    expect(bearerToken('Bearer abc')).toBe('abc')
    expect(bearerToken('bearer abc')).toBe('abc')
    expect(bearerToken('Basic abc')).toBeNull()
    expect(bearerToken(undefined)).toBeNull()
  })
})

describe('token assinado (sobrevive a reinício)', () => {
  it('outra instância com o mesmo segredo aceita o token (API reiniciada)', async () => {
    const token = await loginToken(new AdminSessions(MASTER, Date.now, 'segredo'), PIN_A, tenantA())
    expect(new AdminSessions(MASTER, Date.now, 'segredo').isValidFor(token, tenantA())).toBe(true)
  })

  it('trocar o segredo revoga todas as sessões', async () => {
    const token = await loginToken(new AdminSessions(MASTER, Date.now, 'segredo'), PIN_A, tenantA())
    expect(new AdminSessions(MASTER, Date.now, 'outro').isValidFor(token, tenantA())).toBe(false)
  })

  it('trocar o PIN mestre revoga os tokens mestres', async () => {
    const r = await new AdminSessions(MASTER, Date.now, 'segredo').loginMaster(MASTER, 'master:ip')
    if (!r.ok) throw new Error('login falhou')
    expect(new AdminSessions('99999999', Date.now, 'segredo').isMaster(r.token)).toBe(false)
  })

  it('prazo adulterado não vale', async () => {
    const s = new AdminSessions(MASTER, Date.now, 'segredo')
    const token = await loginToken(s, PIN_A, tenantA())
    const parts = token.split('.')
    expect(parts[0]).toBe('v2')
    // v2.<tenantId|*>.<prazo36>.<nonce>.<assinatura>
    const [v, scope, stamp, nonce, sig] = parts
    const later = (parseInt(stamp!, 36) + 60_000).toString(36)
    expect(s.isValidFor(`${v}.${scope}.${later}.${nonce}.${sig}`, tenantA())).toBe(false)
  })

  it('assinatura adulterada ou token malformado não valem', async () => {
    const s = new AdminSessions(MASTER, Date.now, 'segredo')
    const token = await loginToken(s, PIN_A, tenantA())
    expect(s.isValidFor(`${token.slice(0, -1)}${token.endsWith('A') ? 'B' : 'A'}`, tenantA())).toBe(false)
    expect(s.isValidFor('v2.abc', tenantA())).toBe(false)
  })

  it('escopo do token adulterado para outro perfil não vale', async () => {
    const s = new AdminSessions(MASTER, Date.now, 'segredo')
    const token = await loginToken(s, PIN_A, tenantA())
    const [v, , stamp, nonce, sig] = token.split('.')
    expect(s.isValidFor(`${v}.${tenantB().id}.${stamp}.${nonce}.${sig}`, tenantB())).toBe(false)
  })

  it('cada login gera um token diferente; sair revoga só o seu', async () => {
    const s = new AdminSessions(MASTER)
    const a = await loginToken(s, PIN_A, tenantA())
    const b = await loginToken(s, PIN_A, tenantA())
    expect(a).not.toBe(b)
    s.revoke(a, tenantA())
    expect(s.isValidFor(a, tenantA())).toBe(false)
    expect(s.isValidFor(b, tenantA())).toBe(true)
  })

  it('sem segredo, a chave é aleatória por processo: outra instância não aceita o token', async () => {
    const token = await loginToken(new AdminSessions(MASTER), PIN_A, tenantA())
    expect(new AdminSessions(MASTER).isValidFor(token, tenantA())).toBe(false)
  })

  it('revogados vencidos saem da memória no próximo logout', async () => {
    let now = Date.UTC(2026, 10, 14, 12)
    const s = new AdminSessions(MASTER, () => now, 'segredo')
    const old = await loginToken(s, PIN_A, tenantA())
    s.revoke(old, tenantA())
    now += ADMIN_SESSION_TTL_MS + 1
    s.revoke(await loginToken(s, PIN_A, tenantA()), tenantA())
    expect((s as unknown as { revoked: Map<string, number> }).revoked.has(old)).toBe(false)
  })
})

describe('revoke ignora token forjado', () => {
  it('não guarda token com assinatura inválida nem prazo inventado', async () => {
    const s = new AdminSessions(MASTER, Date.now, 'segredo')
    const forged = `v2.tenant-a.zzzzzzzzzzzz.${'a'.repeat(12)}.${'b'.repeat(43)}`
    s.revoke(forged, tenantA())
    s.revoke('v2.*.zzzz.x.y', null)
    expect((s as unknown as { revoked: Map<string, number> }).revoked.size).toBe(0)
  })
})
