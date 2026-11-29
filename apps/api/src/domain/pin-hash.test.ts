import { describe, expect, it } from 'vitest'
import { hashPin, verifyPin } from './pin-hash.js'

describe('hashPin', () => {
  it('formato scrypt$16384$8$1$<sal>$<hash>', async () => {
    expect(await hashPin('24681012')).toMatch(/^scrypt\$16384\$8\$1\$[A-Za-z0-9_-]+\$[A-Za-z0-9_-]+$/)
  })

  it('sal diferente a cada chamada, mesmo com o mesmo PIN', async () => {
    expect(await hashPin('24681012')).not.toBe(await hashPin('24681012'))
  })

  it('não contém o PIN em claro', async () => {
    expect(await hashPin('24681012')).not.toContain('24681012')
  })
})

describe('verifyPin', () => {
  it('true para o PIN certo', async () => {
    expect(await verifyPin('24681012', await hashPin('24681012'))).toBe(true)
  })

  it('false para o PIN errado', async () => {
    expect(await verifyPin('00000000', await hashPin('24681012'))).toBe(false)
  })

  it('false para string malformada, sem lançar', async () => {
    for (const stored of ['', 'lixo', 'scrypt$16384$8$1$so-sal', 'bcrypt$16384$8$1$abc$def', 'scrypt$x$8$1$abc$def']) {
      expect(await verifyPin('24681012', stored)).toBe(false)
    }
  })
})
