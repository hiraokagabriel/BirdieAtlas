import { describe, expect, it } from 'vitest'
import { EMPTY_USAGE, bulkAthletesBodySchema, deleteBlocker } from './athlete-usage.js'

const reg = (n: number) => ({ tournament: `T${n}`, category: `C${n}`, status: 'approved' })

describe('deleteBlocker', () => {
  it('livre sem inscrição nem ranking', () => {
    expect(deleteBlocker(EMPTY_USAGE)).toBeNull()
  })
  it('descreve inscrições e ranking', () => {
    expect(deleteBlocker({ registrations: [reg(1)], rankingEntries: 2 })).toBe(
      'Não dá para excluir: inscrito em 1 categoria (T1 — C1) e presente em 2 rankings. Remova as inscrições ou desative o atleta.',
    )
  })
  it('corta a lista em três nomes', () => {
    const msg = deleteBlocker({ registrations: [reg(1), reg(2), reg(3), reg(4), reg(5)], rankingEntries: 0 })!
    expect(msg).toContain('inscrito em 5 categorias (T1 — C1; T2 — C2; T3 — C3; e mais 2)')
  })
})

describe('bulkAthletesBodySchema', () => {
  it('aceita 1 a 100 ids e ação conhecida', () => {
    expect(bulkAthletesBodySchema.safeParse({ ids: ['a'], action: 'delete' }).success).toBe(true)
    expect(bulkAthletesBodySchema.safeParse({ ids: [], action: 'delete' }).success).toBe(false)
    expect(bulkAthletesBodySchema.safeParse({ ids: ['a'], action: 'nuke' }).success).toBe(false)
    expect(bulkAthletesBodySchema.safeParse({ ids: Array.from({ length: 101 }, (_, i) => String(i)), action: 'activate' }).success).toBe(false)
  })
})
