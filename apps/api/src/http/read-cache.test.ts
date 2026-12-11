import Fastify from 'fastify'
import { afterEach, describe, expect, it } from 'vitest'
import { registerReadCache } from './read-cache.js'

async function buildApp(ttlMs?: number) {
  const app = Fastify()
  registerReadCache(app, ttlMs)
  const calls = { summary: 0, live: 0 }
  app.get('/tournaments/:id/public-summary', async (request) => ({ n: ++calls.summary, id: (request.params as { id: string }).id }))
  app.get('/tournaments/:id/live/matches', async () => ({ n: ++calls.live }))
  app.get('/tournaments/:id/categories', async (_request, reply) => reply.status(404).send({ error: 'x' }))
  app.put('/tournaments/:id', async () => ({ ok: true }))
  return { app, calls }
}

describe('cache de leituras públicas', () => {
  afterEach(() => {
    delete process.env['DEV_ADMIN_MODE']
  })

  it('a segunda leitura igual vem do cache; outra URL consulta de novo', async () => {
    const { app, calls } = await buildApp()
    const first = await app.inject({ method: 'GET', url: '/tournaments/a/public-summary' })
    const second = await app.inject({ method: 'GET', url: '/tournaments/a/public-summary' })
    expect(first.headers['x-cache']).toBeUndefined()
    expect(second.headers['x-cache']).toBe('HIT')
    expect(second.json()).toEqual(first.json())
    expect(second.headers['content-type']).toContain('application/json')
    await app.inject({ method: 'GET', url: '/tournaments/b/public-summary' })
    expect(calls.summary).toBe(2)
  })

  it('qualquer escrita esvazia o cache', async () => {
    const { app, calls } = await buildApp()
    await app.inject({ method: 'GET', url: '/tournaments/a/public-summary' })
    await app.inject({ method: 'PUT', url: '/tournaments/a' })
    const after = await app.inject({ method: 'GET', url: '/tournaments/a/public-summary' })
    expect(after.headers['x-cache']).toBeUndefined()
    expect(calls.summary).toBe(2)
  })

  it('não guarda ao vivo nem resposta de erro', async () => {
    const { app, calls } = await buildApp()
    for (let i = 0; i < 2; i++) await app.inject({ method: 'GET', url: '/tournaments/a/live/matches' })
    expect(calls.live).toBe(2)
    for (let i = 0; i < 2; i++) expect((await app.inject({ method: 'GET', url: '/tournaments/a/categories' })).headers['x-cache']).toBeUndefined()
  })

  it('admin nunca recebe nem grava cache', async () => {
    process.env['DEV_ADMIN_MODE'] = 'true'
    const { app, calls } = await buildApp()
    for (let i = 0; i < 2; i++) await app.inject({ method: 'GET', url: '/tournaments/a/public-summary' })
    expect(calls.summary).toBe(2)
  })

  it('entrada vencida consulta de novo', async () => {
    const { app, calls } = await buildApp(0)
    for (let i = 0; i < 2; i++) await app.inject({ method: 'GET', url: '/tournaments/a/public-summary' })
    expect(calls.summary).toBe(2)
  })
})
