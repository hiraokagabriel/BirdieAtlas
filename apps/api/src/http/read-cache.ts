import type { FastifyInstance, FastifyRequest } from 'fastify'
import { isAdminRequest } from '../middleware/admin-guard.js'
import { bumpWriteEpoch } from './read-memo.js'

/**
 * Cache em memória das leituras públicas: o banco (Supabase Free, 5 GB de saída por ciclo) só é consultado uma vez
 * por rota a cada TTL, não a cada visitante. Vale com uma instância só da API (Render Free); com mais de uma, cada
 * instância teria o próprio cache e uma escrita só limparia o da instância que a recebeu (o TTL limita o atraso).
 *
 * - só GET de rotas da lista abaixo, nunca de admin (o admin vê torneio oculto e precisa do dado fresco);
 * - qualquer escrita (POST/PUT/PATCH/DELETE) esvazia tudo, antes de a resposta da escrita sair;
 * - só respostas 200; o corpo guardado é o JSON já serializado.
 */
export const READ_CACHE_TTL_MS = 20_000
const MAX_ENTRIES = 500
// O navegador também reaproveita a resposta por alguns segundos: menos requisições por visitante e menos pressão no limite.
const BROWSER_CACHE = 'public, max-age=5, stale-while-revalidate=15'

// Rotas que o portal público lê. Ao vivo (`/live/*`) fica de fora: placar precisa de segundos, não de 20 s.
const CACHEABLE =
  /^\/(tournaments(\/by-slug\/:slug|\/:id\/(public-summary|categories|brackets)|\/categories\/:categoryId\/(draws|registrations))?|draws\/:drawId\/(standings|matches)|rankings(\/:rankingId(\/(entries|tournaments))?)?|tenants\/by-slug\/:slug)$/

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS'])

export function registerReadCache(app: FastifyInstance, ttlMs = READ_CACHE_TTL_MS) {
  const entries = new Map<string, { payload: string; expires: number }>()
  // Cada escrita avança a geração: uma leitura que começou antes dela não grava o dado velho depois.
  let generation = 0
  const pending = new WeakMap<FastifyRequest, { key: string; generation: number }>()

  // `preHandler` roda depois do tenant, do guard de admin e do filtro de torneio oculto (todos `onRequest`).
  app.addHook('preHandler', async (request, reply) => {
    const route = request.routeOptions.url
    if (request.method !== 'GET' || route === undefined || !CACHEABLE.test(route) || isAdminRequest(request)) return
    const key = `${request.tenant?.id ?? ''}|${request.url}`
    const hit = entries.get(key)
    if (hit && hit.expires > Date.now()) {
      return reply.header('x-cache', 'HIT').header('cache-control', BROWSER_CACHE).header('vary', 'X-Tenant').type('application/json; charset=utf-8').send(hit.payload)
    }
    pending.set(request, { key, generation })
  })

  app.addHook('onSend', async (request, reply, payload) => {
    if (!SAFE_METHODS.has(request.method)) {
      generation++
      bumpWriteEpoch()
      entries.clear()
      return payload
    }
    const miss = pending.get(request)
    if (miss && reply.statusCode === 200) reply.header('cache-control', BROWSER_CACHE).header('vary', 'X-Tenant')
    if (miss && reply.statusCode === 200 && typeof payload === 'string' && miss.generation === generation) {
      entries.delete(miss.key)
      if (entries.size >= MAX_ENTRIES) entries.delete(entries.keys().next().value as string)
      entries.set(miss.key, { payload, expires: Date.now() + ttlMs })
    }
    return payload
  })
}
