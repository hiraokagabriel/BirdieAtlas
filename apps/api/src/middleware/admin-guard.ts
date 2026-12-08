import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import { z } from 'zod'
import { AdminSessions, bearerToken, parseAdminPin, type LoginResult } from '../domain/admin-session.js'
import { requestTenant } from './tenant-scope.js'

// ---------------------------------------------------------------------------
// Admin Guard
//
// Enquanto o Clerk não está integrado, há dois modos:
// - Sem ADMIN_PIN (desenvolvimento, E2E): o modo admin é global, controlado por
//   DEV_ADMIN_MODE (via .env ou PATCH /dev/admin-mode). Vale para todo perfil.
// - Com ADMIN_PIN (rede local): só a requisição com token de sessão válido
//   (Authorization: Bearer) é admin. O token é do perfil da requisição (PIN do perfil,
//   POST /admin/session) ou mestre (PIN mestre, POST /admin/master-session).
//   DEV_ADMIN_MODE é ignorado e PATCH /dev/admin-mode responde 403.
//
// Rotas MASTER_ONLY (criar perfil, editar perfil, trocar PIN de perfil) exigem o mestre; sem ADMIN_PIN, o modo DEV basta.
// O guard roda como hook global (ver adminGuardHook), depois do tenantScopeHook, que define request.tenant.
// ---------------------------------------------------------------------------

const READ_METHODS = new Set(['GET', 'HEAD'])

/** Leituras que devolvem dados pessoais de atletas ou notas internas (inclui as pendências do painel): só para admin. */
const ADMIN_ONLY_READS = new Set([
  '/dashboard/attention',
  '/athletes',
  '/athletes/export.csv',
  '/clubs/:id/athletes/export.csv',
  '/athletes/:id',
  '/athletes/:id/usage',
  '/registrations/tournament/:tournamentId',
  '/draws/matches/:matchId/result-history',
  '/tournaments/:id/registrations/export.csv',
  '/tournaments/:id/qualifier-slots',
  '/tournaments/:id/snapshots',
  '/tenant-links',
])

/** Escritas de perfil que exigem o PIN mestre (ou o modo DEV). Qualquer outra escrita em /tenants é recusada. */
const MASTER_ONLY = new Set(['POST /tenants', 'PUT /tenants/:id', 'PUT /tenants/:id/pin'])

/** Rotas que controlam o próprio acesso admin ficam fora do guard. */
const GUARD_EXEMPT = new Set(['/dev/admin-mode', '/admin/session', '/admin/master-session'])

let adminSessions: AdminSessions | null = null

/**
 * Liga (PIN válido) ou desliga (vazio) o modo PIN. Chamado na subida da API; PIN curto lança erro.
 * `secret` (ADMIN_SESSION_SECRET) entra na chave que assina os tokens; obrigatório em produção.
 */
export function configureAdminPin(raw: string | undefined, secret = ''): boolean {
  const pin = parseAdminPin(raw)
  adminSessions = pin ? new AdminSessions(pin, Date.now, secret) : null
  return adminSessions !== null
}

export function isAdminRequest(request: FastifyRequest): boolean {
  const sessions = adminSessions
  if (!sessions) return process.env['DEV_ADMIN_MODE'] === 'true'
  if (request.tenant === undefined) return false
  return sessions.isValidFor(bearerToken(request.headers.authorization), request.tenant)
}

function isMasterRequest(request: FastifyRequest): boolean {
  const sessions = adminSessions
  if (!sessions) return process.env['DEV_ADMIN_MODE'] === 'true'
  return sessions.isMaster(bearerToken(request.headers.authorization))
}

export function requiresAdmin(method: string, routeUrl: string | undefined): boolean {
  // Preflight CORS nunca carrega credenciais nem altera dados.
  if (method === 'OPTIONS') return false
  if (routeUrl === undefined || GUARD_EXEMPT.has(routeUrl)) return false
  if (!READ_METHODS.has(method)) return true
  return ADMIN_ONLY_READS.has(routeUrl)
}

function requiresMaster(method: string, routeUrl: string): boolean {
  return MASTER_ONLY.has(`${method} ${routeUrl}`)
}

/** Escrita em /tenants que não está em MASTER_ONLY: não deveria existir, então recusa mesmo com modo admin. */
function isUnlistedTenantWrite(method: string, routeUrl: string): boolean {
  return /^\/tenants(\/|$)/.test(routeUrl) && requiresAdmin(method, routeUrl) && !requiresMaster(method, routeUrl)
}

export async function adminGuardHook(request: FastifyRequest, reply: FastifyReply): Promise<void> {
  const routeUrl = request.routeOptions.url
  if (routeUrl !== undefined && isUnlistedTenantWrite(request.method, routeUrl)) {
    return reply.status(403).send({ error: 'Esta escrita de perfil não é permitida.', code: 'TENANT_WRITE_FORBIDDEN' })
  }
  if (!requiresAdmin(request.method, routeUrl)) return

  if (routeUrl !== undefined && requiresMaster(request.method, routeUrl)) {
    if (isMasterRequest(request)) return
    return reply.status(403).send({
      error: 'Acesso negado: esta operação exige o PIN mestre.',
      code: 'MASTER_SESSION_REQUIRED',
      details: { hint: 'Entre com o PIN mestre e tente de novo.' },
    })
  }

  if (isAdminRequest(request)) return

  return reply.status(403).send({
    error: 'Acesso negado: esta operação exige o modo admin.',
    code: 'ADMIN_MODE_DISABLED',
    details: {
      hint: adminSessions
        ? 'Entre como admin com o PIN (botão no canto da tela) e tente de novo.'
        : 'Ligue DEV_ADMIN_MODE=true no .env da API ou use o botão de modo admin no painel.',
    },
  })
}

// ---------------------------------------------------------------------------
// GET/POST/DELETE /admin/session: estado, entrada com PIN do perfil e saída.
// POST /admin/master-session: entrada com PIN mestre (criar perfis, trocar PINs).
// ---------------------------------------------------------------------------

const loginSchema = z.object({ pin: z.string().trim().min(1).max(64) })

function sendLoginFailure(reply: FastifyReply, result: Extract<LoginResult, { ok: false }>) {
  if (result.reason === 'locked') {
    const retryAfterSeconds = Math.ceil(result.retryAfterMs / 1000)
    return reply.status(429).header('Retry-After', String(retryAfterSeconds)).send({
      error: `Muitas tentativas com PIN errado. Tente de novo em ${retryAfterSeconds} s.`,
      code: 'TOO_MANY_ATTEMPTS',
      details: { retryAfterSeconds },
    })
  }
  return reply.status(401).send({ error: 'PIN incorreto.', code: 'INVALID_PIN' })
}

export async function adminSessionRoutes(app: FastifyInstance) {
  app.get('/admin/session', async (request) => ({ pinRequired: adminSessions !== null, admin: isAdminRequest(request) }))

  // Em produção, além do bloqueio por IP após 5 erros, no máximo 10 tentativas por minuto por IP.
  app.post('/admin/session', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (request, reply) => {
    const { pin } = loginSchema.parse(request.body)
    const sessions = adminSessions
    if (!sessions) {
      return reply.status(409).send({ error: 'O PIN de admin não está configurado nesta API.', code: 'ADMIN_PIN_NOT_CONFIGURED' })
    }
    const tenant = requestTenant(request)
    // Perfil sem PIN confere o mestre: conta erros na chave do mestre, para não somar 5 tentativas por perfil.
    const clientKey = tenant.pinHash === null ? `master:${request.ip}` : `${tenant.id}:${request.ip}`
    const result = await sessions.login(pin, clientKey, tenant)
    if (!result.ok) return sendLoginFailure(reply, result)
    return { token: result.token, expiresAt: result.expiresAt.toISOString() }
  })

  app.post('/admin/master-session', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (request, reply) => {
    const { pin } = loginSchema.parse(request.body)
    const sessions = adminSessions
    if (!sessions) {
      return reply.status(409).send({ error: 'O PIN de admin não está configurado nesta API.', code: 'ADMIN_PIN_NOT_CONFIGURED' })
    }
    const result = await sessions.loginMaster(pin, `master:${request.ip}`)
    if (!result.ok) return sendLoginFailure(reply, result)
    return { token: result.token, expiresAt: result.expiresAt.toISOString() }
  })

  app.delete('/admin/session', async (request, reply) => {
    adminSessions?.revoke(bearerToken(request.headers.authorization), request.tenant ?? null)
    return reply.status(204).send()
  })
}

// ---------------------------------------------------------------------------
// PATCH/GET /dev/admin-mode: liga/desliga sem reiniciar o servidor.
// Não é registrada em produção. Com ADMIN_PIN, o PATCH é recusado.
// ---------------------------------------------------------------------------

const toggleSchema = z.object({
  enabled: z.boolean(),
})

export async function devAdminModeRoutes(app: FastifyInstance) {
  if (process.env['NODE_ENV'] === 'production') return

  app.patch('/dev/admin-mode', async (request, reply) => {
    const { enabled } = toggleSchema.parse(request.body)
    if (adminSessions) {
      return reply.status(403).send({
        error: 'Com PIN de admin configurado, o modo admin global fica desligado. Entre com o PIN.',
        code: 'ADMIN_PIN_ENABLED',
      })
    }
    process.env['DEV_ADMIN_MODE'] = enabled ? 'true' : 'false'
    return reply.send({ adminMode: enabled })
  })

  app.get('/dev/admin-mode', async (request, reply) => {
    return reply.send({ adminMode: isAdminRequest(request) })
  })
}
