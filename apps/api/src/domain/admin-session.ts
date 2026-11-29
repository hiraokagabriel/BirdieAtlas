import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { verifyPin } from './pin-hash.js'

// Sessões de admin por PIN, uma por perfil (tenant). O token só vale no próprio perfil.
// - PIN do perfil: `tenants.admin_pin_hash`. Perfil sem PIN aceita o PIN mestre (`ADMIN_PIN`).
// - Sessão mestre (escopo `*`, 15 min): cria perfis e troca PINs; não abre perfil com PIN próprio.
// O token é assinado (HMAC), sem guardar sessão. A assinatura cobre uma impressão do PIN atual (hash do perfil, ou o
// mestre): trocar o PIN derruba as sessões. Com ADMIN_SESSION_SECRET, reiniciar a API não derruba ninguém e trocar o
// segredo revoga tudo. Sem segredo, a chave é aleatória por processo (reiniciar derruba as sessões).
// Sair revoga o token só em memória e só nesta instância.

// 8+: com o bloqueio por IP, mesmo vários aparelhos na rede levariam meses para testar 10^8 PINs numéricos.
export const ADMIN_PIN_MIN_LENGTH = 8
export const ADMIN_SESSION_TTL_MS = 12 * 60 * 60 * 1000
export const MASTER_SESSION_TTL_MS = 15 * 60 * 1000
export const MAX_FAILED_PIN_ATTEMPTS = 5
export const PIN_LOCKOUT_MS = 60 * 1000

const MASTER_SCOPE = '*'

/** PIN vazio ou ausente desliga o modo PIN. Curto demais é erro de configuração: a API não sobe. */
export function parseAdminPin(raw: string | undefined): string | null {
  const pin = raw?.trim() ?? ''
  if (pin === '') return null
  if (pin.length < ADMIN_PIN_MIN_LENGTH) {
    throw new Error(`ADMIN_PIN precisa de pelo menos ${ADMIN_PIN_MIN_LENGTH} caracteres.`)
  }
  return pin
}

const digest = (value: string) => createHash('sha256').update(value).digest()

export interface SessionTenant {
  id: string
  pinHash: string | null
}

export type LoginResult =
  | { ok: true; token: string; expiresAt: Date }
  | { ok: false; reason: 'invalid_pin' }
  | { ok: false; reason: 'locked'; retryAfterMs: number }

export class AdminSessions {
  private readonly masterDigest: Buffer | null
  private readonly masterPrint: string
  private readonly signingKey: Buffer
  private readonly revoked = new Map<string, number>()
  private readonly failures = new Map<string, { count: number; lockedUntil: number }>()

  constructor(masterPin: string | null, private readonly now: () => number = Date.now, secret = '') {
    this.masterDigest = masterPin === null ? null : digest(masterPin)
    this.masterPrint = masterPin === null ? 'none' : digest(`master:${masterPin}`).toString('base64url')
    this.signingKey = secret ? createHmac('sha256', 'birdie-admin-session:v2').update(secret).digest() : randomBytes(32)
  }

  /** Impressão do PIN que abre o perfil: muda quando o PIN muda, e o token antigo deixa de valer. */
  private tenantPrint(tenant: SessionTenant): string {
    return tenant.pinHash ?? `master:${this.masterPrint}`
  }

  private sign(scope: string, payload: string, print: string): string {
    return createHmac('sha256', this.signingKey).update(`v2.${scope}.${payload}.${print}`).digest('base64url')
  }

  private isMasterPin(pin: string): boolean {
    return this.masterDigest !== null && timingSafeEqual(digest(pin), this.masterDigest)
  }

  /** Conta erros por `clientKey` (`<tenantId>:<ip>` ou `master:<ip>`): 5 seguidos bloqueiam essa chave por 1 minuto. */
  private async attempt(clientKey: string, check: () => Promise<boolean>, issue: () => LoginResult): Promise<LoginResult> {
    const now = this.now()
    const failure = this.failures.get(clientKey)
    if (failure && failure.lockedUntil > now) return { ok: false, reason: 'locked', retryAfterMs: failure.lockedUntil - now }

    if (!(await check())) {
      // Ao bloquear, a contagem volta a zero: depois do minuto, mais 5 tentativas.
      const count = (failure?.count ?? 0) + 1
      const locked = count >= MAX_FAILED_PIN_ATTEMPTS
      for (const [key, f] of this.failures) if (f.lockedUntil !== 0 && f.lockedUntil <= now) this.failures.delete(key)
      this.failures.set(clientKey, { count: locked ? 0 : count, lockedUntil: locked ? now + PIN_LOCKOUT_MS : 0 })
      return locked ? { ok: false, reason: 'locked', retryAfterMs: PIN_LOCKOUT_MS } : { ok: false, reason: 'invalid_pin' }
    }
    this.failures.delete(clientKey)
    return issue()
  }

  private issue(scope: string, ttl: number, print: string): LoginResult {
    // Formato v2.<escopo>.<prazo em base 36>.<nonce>.<assinatura>: o nonce deixa cada sessão única.
    const expiresAt = this.now() + ttl
    const payload = `${expiresAt.toString(36)}.${randomBytes(9).toString('base64url')}`
    return { ok: true, token: `v2.${scope}.${payload}.${this.sign(scope, payload, print)}`, expiresAt: new Date(expiresAt) }
  }

  /** PIN do perfil; perfil sem PIN aceita o mestre. */
  login(pin: string, clientKey: string, tenant: SessionTenant): Promise<LoginResult> {
    return this.attempt(
      clientKey,
      async () => (tenant.pinHash === null ? this.isMasterPin(pin) : verifyPin(pin, tenant.pinHash)),
      () => this.issue(tenant.id, ADMIN_SESSION_TTL_MS, this.tenantPrint(tenant)),
    )
  }

  loginMaster(pin: string, clientKey: string): Promise<LoginResult> {
    return this.attempt(
      clientKey,
      async () => this.isMasterPin(pin),
      () => this.issue(MASTER_SCOPE, MASTER_SESSION_TTL_MS, this.masterPrint),
    )
  }

  /** Escopo e prazo do token se a assinatura confere com `print`, ou null. Não olha a revogação. */
  private parse(token: string, print: (scope: string) => string | null): { scope: string; expiresAt: number } | null {
    const match = /^v2\.(\*|[A-Za-z0-9_-]{1,64})\.(([0-9a-z]{1,12})\.[A-Za-z0-9_-]{12})\.([A-Za-z0-9_-]{43})$/.exec(token)
    const [, scope, payload, stamp, signature] = match ?? []
    if (!scope || !payload || !stamp || !signature) return null
    const expectedPrint = print(scope)
    if (expectedPrint === null) return null
    if (!timingSafeEqual(Buffer.from(signature), Buffer.from(this.sign(scope, payload, expectedPrint)))) return null
    const expiresAt = parseInt(stamp, 36)
    const now = this.now()
    // Prazo além do TTL só sairia de uma chave vazada: recusa.
    const ttl = scope === MASTER_SCOPE ? MASTER_SESSION_TTL_MS : ADMIN_SESSION_TTL_MS
    return expiresAt > now && expiresAt <= now + ttl ? { scope, expiresAt } : null
  }

  private live(token: string | null, print: (scope: string) => string | null): boolean {
    return token !== null && !this.revoked.has(token) && this.parse(token, print) !== null
  }

  isMaster(token: string | null): boolean {
    return this.live(token, (scope) => (scope === MASTER_SCOPE ? this.masterPrint : null))
  }

  /** Token do próprio perfil; o mestre vale só em perfil sem PIN. */
  isValidFor(token: string | null, tenant: SessionTenant): boolean {
    if (tenant.pinHash === null && this.isMaster(token)) return true
    return this.live(token, (scope) => (scope === tenant.id ? this.tenantPrint(tenant) : null))
  }

  /**
   * Revoga um token válido (do perfil `tenant` ou mestre) até o prazo dele. Token forjado ou vencido é ignorado:
   * a rota de sair fica fora do guard, e guardar qualquer string encheria a memória.
   */
  revoke(token: string | null, tenant: SessionTenant | null): void {
    if (token === null || this.revoked.has(token)) return
    const parsed =
      this.parse(token, (scope) => (scope === MASTER_SCOPE ? this.masterPrint : null)) ??
      (tenant ? this.parse(token, (scope) => (scope === tenant.id ? this.tenantPrint(tenant) : null)) : null)
    if (parsed === null) return
    const now = this.now()
    for (const [t, exp] of this.revoked) if (exp <= now) this.revoked.delete(t)
    this.revoked.set(token, parsed.expiresAt)
  }
}

/** Token de `Authorization: Bearer <token>`, ou `null`. */
export function bearerToken(header: string | undefined): string | null {
  const match = /^Bearer\s+(\S+)$/i.exec(header ?? '')
  return match?.[1] ?? null
}
