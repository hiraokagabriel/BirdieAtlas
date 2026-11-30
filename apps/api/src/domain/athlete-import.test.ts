import { describe, expect, it } from 'vitest'
import {
  IMPORT_CANDIDATES_MAX_PEOPLE,
  IMPORT_CANDIDATES_PER_PERSON,
  importCandidatesBodySchema,
  importFromProfileBodySchema,
  matchImportCandidates,
  toPublicCandidate,
  type ImportCandidateRow,
} from './athlete-import.js'

let seq = 0
function row(over: Partial<ImportCandidateRow> = {}): ImportCandidateRow {
  seq += 1
  return {
    id: `id-${seq}`,
    publicCode: 100000 + seq,
    name: 'Fulano de Tal',
    gender: 'M',
    nationality: 'BR',
    photoUrl: null,
    birthYear: 1990,
    tenantName: 'Federação A',
    tenantSlug: 'fed-a',
    ...over,
  } as ImportCandidateRow
}

describe('importCandidatesBodySchema', () => {
  it('limites exportados', () => {
    expect(IMPORT_CANDIDATES_MAX_PEOPLE).toBe(200)
    expect(IMPORT_CANDIDATES_PER_PERSON).toBe(5)
  })

  it('aceita só código de 6 dígitos e o transforma em número', () => {
    const out = importCandidatesBodySchema.parse({ people: [{ code: '123456' }] })
    expect(out.people[0]?.code).toBe(123456)
  })

  it('aceita nome com ano de nascimento', () => {
    const out = importCandidatesBodySchema.parse({ people: [{ name: 'Ana Souza', birthYear: 1995 }] })
    expect(out.people[0]).toMatchObject({ name: 'Ana Souza', birthYear: 1995 })
  })

  it('aceita nome nos limites de 2 e 80 caracteres', () => {
    expect(importCandidatesBodySchema.safeParse({ people: [{ name: 'Al', birthYear: 1990 }] }).success).toBe(true)
    expect(importCandidatesBodySchema.safeParse({ people: [{ name: 'a'.repeat(80), birthYear: 1990 }] }).success).toBe(true)
  })

  it('recusa só nome, sem ano', () => {
    expect(importCandidatesBodySchema.safeParse({ people: [{ name: 'Ana Souza' }] }).success).toBe(false)
  })

  it('recusa nome de 1 caractere', () => {
    expect(importCandidatesBodySchema.safeParse({ people: [{ name: 'A', birthYear: 1990 }] }).success).toBe(false)
  })

  it('recusa nome de 81 caracteres', () => {
    expect(importCandidatesBodySchema.safeParse({ people: [{ name: 'a'.repeat(81), birthYear: 1990 }] }).success).toBe(false)
  })

  it('recusa código com zero à esquerda', () => {
    expect(importCandidatesBodySchema.safeParse({ people: [{ code: '012345' }] }).success).toBe(false)
  })

  it('recusa pessoa vazia', () => {
    expect(importCandidatesBodySchema.safeParse({ people: [{}] }).success).toBe(false)
  })

  it('recusa lista vazia', () => {
    expect(importCandidatesBodySchema.safeParse({ people: [] }).success).toBe(false)
  })

  it('aceita 200 pessoas e recusa 201', () => {
    const mk = (n: number) => ({ people: Array.from({ length: n }, () => ({ code: '123456' })) })
    expect(importCandidatesBodySchema.safeParse(mk(200)).success).toBe(true)
    expect(importCandidatesBodySchema.safeParse(mk(201)).success).toBe(false)
  })
})

describe('importFromProfileBodySchema', () => {
  it('exige sourceAthleteId', () => {
    expect(importFromProfileBodySchema.safeParse({}).success).toBe(false)
  })

  it('recusa sourceAthleteId vazio', () => {
    expect(importFromProfileBodySchema.safeParse({ sourceAthleteId: '' }).success).toBe(false)
  })

  it('birthYear é opcional e vira null quando ausente', () => {
    expect(importFromProfileBodySchema.parse({ sourceAthleteId: 'abc' })).toMatchObject({ sourceAthleteId: 'abc', birthYear: null })
  })

  it('aceita birthYear válido e recusa fora da faixa', () => {
    expect(importFromProfileBodySchema.parse({ sourceAthleteId: 'abc', birthYear: 1990 }).birthYear).toBe(1990)
    expect(importFromProfileBodySchema.safeParse({ sourceAthleteId: 'abc', birthYear: 1800 }).success).toBe(false)
  })
})

describe('matchImportCandidates', () => {
  it('devolve uma lista por pessoa, alinhada ao índice', () => {
    const a = row({ publicCode: 111111 })
    const out = matchImportCandidates([{ code: 999999 }, { code: 111111 }], [a])
    expect(out).toEqual([[], [a]])
  })

  it('código casa sem olhar nome nem ano', () => {
    const a = row({ publicCode: 222222, name: 'Outro Nome', birthYear: null })
    expect(matchImportCandidates([{ code: 222222, name: 'Ana', birthYear: 2001 }], [a])).toEqual([[a]])
  })

  it('nome casa pela normalização fold, com acento, caixa e espaços', () => {
    const a = row({ name: 'jose da silva', birthYear: 1990 })
    expect(matchImportCandidates([{ name: 'JOSÉ  da Silva', birthYear: 1990 }], [a])).toEqual([[a]])
  })

  it("apóstrofo vira espaço: D'Ávila casa com d avila", () => {
    const a = row({ name: 'd avila', birthYear: 1985 })
    expect(matchImportCandidates([{ name: "D'Ávila", birthYear: 1985 }], [a])).toEqual([[a]])
  })

  it('nome com ano diferente não casa', () => {
    const a = row({ name: 'Ana Souza', birthYear: 1990 })
    expect(matchImportCandidates([{ name: 'Ana Souza', birthYear: 1991 }], [a])).toEqual([[]])
  })

  it('linha sem ano não casa por nome', () => {
    const a = row({ name: 'Ana Souza', birthYear: null })
    expect(matchImportCandidates([{ name: 'Ana Souza', birthYear: 1990 }], [a])).toEqual([[]])
  })

  it('pessoa sem ano não casa por nome', () => {
    const a = row({ name: 'Ana Souza', birthYear: 1990 })
    expect(matchImportCandidates([{ name: 'Ana Souza' }], [a])).toEqual([[]])
    expect(matchImportCandidates([{ name: 'Ana Souza', birthYear: null }], [a])).toEqual([[]])
  })

  it('código vem antes de nome, mesmo quando a linha por nome aparece primeiro', () => {
    const byName = row({ publicCode: 300001, name: 'Ana Souza', birthYear: 1990 })
    const byCode = row({ publicCode: 300002, name: 'Outra Pessoa', birthYear: 1970 })
    const [list] = matchImportCandidates([{ code: 300002, name: 'Ana Souza', birthYear: 1990 }], [byName, byCode])
    expect(list).toEqual([byCode, byName])
  })

  it('um candidato por publicCode: fica a primeira linha recebida', () => {
    const first = row({ publicCode: 400000, tenantSlug: 'fed-a' })
    const second = row({ publicCode: 400000, tenantSlug: 'fed-b' })
    expect(matchImportCandidates([{ code: 400000 }], [first, second])).toEqual([[first]])
  })

  it('mesma linha casando por código e por nome aparece uma vez só', () => {
    const a = row({ publicCode: 500000, name: 'Ana Souza', birthYear: 1990 })
    expect(matchImportCandidates([{ code: 500000, name: 'Ana Souza', birthYear: 1990 }], [a])).toEqual([[a]])
  })

  it('limita a 5 candidatos por pessoa, mantendo a ordem recebida', () => {
    const rows = Array.from({ length: 8 }, (_, i) => row({ publicCode: 600000 + i, name: 'Ana Souza', birthYear: 1990 }))
    const [list] = matchImportCandidates([{ name: 'Ana Souza', birthYear: 1990 }], rows)
    expect(list).toEqual(rows.slice(0, IMPORT_CANDIDATES_PER_PERSON))
  })

  it('sem linhas, cada pessoa recebe lista vazia', () => {
    expect(matchImportCandidates([{ code: 123456 }, { name: 'Ana', birthYear: 1990 }], [])).toEqual([[], []])
  })
})

describe('toPublicCandidate', () => {
  it('remove birthYear e mantém os demais campos', () => {
    const r = row({ birthYear: 1990 })
    const out = toPublicCandidate(r)
    expect('birthYear' in out).toBe(false)
    expect(out).toEqual({
      id: r.id,
      publicCode: r.publicCode,
      name: r.name,
      gender: r.gender,
      nationality: r.nationality,
      photoUrl: r.photoUrl,
      tenantName: r.tenantName,
      tenantSlug: r.tenantSlug,
    })
  })
})

describe('importCandidatesBodySchema: oráculo do ano', () => {
  it('recusa o mesmo nome com anos diferentes no lote', () => {
    const people = [1990, 1991].map((birthYear) => ({ name: 'José da Silva', birthYear }))
    expect(importCandidatesBodySchema.safeParse({ people }).success).toBe(false)
  })

  it('aceita o mesmo nome com o mesmo ano, e nomes diferentes com anos diferentes', () => {
    const same = [{ name: 'José da Silva', birthYear: 1990 }, { name: 'JOSE DA SILVA', birthYear: 1990 }]
    const other = [{ name: 'Ana', birthYear: 1990 }, { name: 'Bia', birthYear: 1991 }]
    expect(importCandidatesBodySchema.safeParse({ people: same }).success).toBe(true)
    expect(importCandidatesBodySchema.safeParse({ people: other }).success).toBe(true)
  })
})
