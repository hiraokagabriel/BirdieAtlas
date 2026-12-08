import type { FastifyReply, FastifyRequest } from 'fastify'
import { pathResourceRefs } from '../domain/tenant-scope.js'
import { anyHiddenTournament } from '../services/tenant-scope.js'
import { isAdminRequest } from './admin-guard.js'

// Torneio oculto (`tournaments.hidden`) não aparece no portal público: quem não é admin recebe 404 em qualquer leitura
// cujo caminho aponte para ele (torneio, categoria, chave, partida ou inscrição). As listas filtram na própria consulta.
// Escritas e rotas globais ficam de fora (o guard de admin já cuida das escritas).

/** Hook `onRequest`: roda depois do tenantScopeHook e do adminGuardHook. */
export async function hiddenTournamentHook(request: FastifyRequest, reply: FastifyReply): Promise<void> {
  const routeUrl = request.routeOptions.url
  if (routeUrl === undefined || (request.method !== 'GET' && request.method !== 'HEAD')) return
  if (/^\/(health|dev|admin|tenants)(\/|$)/.test(routeUrl)) return
  if (isAdminRequest(request)) return
  const refs = pathResourceRefs(routeUrl, request.params as Record<string, string>)
  if (refs.length === 0 || !(await anyHiddenTournament(refs))) return
  return reply.status(404).send({ error: 'Tournament not found', code: 'TOURNAMENT_NOT_FOUND' })
}
