import Fastify from 'fastify'
import { describe, expect, it } from 'vitest'
import { memoRead } from './read-memo.js'
import { registerReadCache } from './read-cache.js'

describe('memoRead', () => {
  it('a segunda leitura da mesma chave reaproveita o resultado; outra chave consulta de novo', async () => {
    let calls = 0
    const load = async () => ++calls
    expect(await memoRead('t:a', load)).toBe(1)
    expect(await memoRead('t:a', load)).toBe(1)
    expect(await memoRead('t:b', load)).toBe(2)
  })

  it('leituras simultâneas compartilham uma só consulta', async () => {
    let calls = 0
    const load = async () => {
      await new Promise((resolve) => setTimeout(resolve, 5))
      return ++calls
    }
    const [x, y] = await Promise.all([memoRead('s:a', load), memoRead('s:a', load)])
    expect([x, y]).toEqual([1, 1])
  })

  it('entrada vencida consulta de novo', async () => {
    let calls = 0
    const load = async () => ++calls
    await memoRead('ttl:a', load, 0)
    expect(await memoRead('ttl:a', load, 0)).toBe(2)
  })

  it('erro não fica guardado', async () => {
    let calls = 0
    const load = async () => {
      if (++calls === 1) throw new Error('falhou')
      return 'ok'
    }
    await expect(memoRead('err:a', load)).rejects.toThrow('falhou')
    expect(await memoRead('err:a', load)).toBe('ok')
  })

  it('qualquer escrita HTTP esvazia o memo', async () => {
    const app = Fastify()
    registerReadCache(app)
    app.put('/tournaments/:id', async () => ({ ok: true }))
    let calls = 0
    const load = async () => ++calls
    await memoRead('w:a', load)
    await app.inject({ method: 'PUT', url: '/tournaments/a' })
    expect(await memoRead('w:a', load)).toBe(2)
  })
})
