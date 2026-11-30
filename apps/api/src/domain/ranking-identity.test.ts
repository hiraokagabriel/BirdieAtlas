import { describe, expect, it } from 'vitest'
import { personKey, pickCanonicalAthlete } from './ranking-identity.js'

type Candidate = Parameters<typeof pickCanonicalAthlete>[0][number]

const PAI = 'tenant-pai'
const FILHO = 'tenant-filho'

function cand(id: string, over: Partial<Candidate> = {}): Candidate {
  return { id, tenantId: PAI, importedFromAthleteId: null, deletedAt: null, ...over }
}

describe('personKey', () => {
  it('usa o código sozinho para simples', () => {
    expect(personKey([123456])).toBe('123456')
  })

  it('ordena os códigos da dupla de forma crescente', () => {
    expect(personKey([654321, 123456])).toBe('123456::654321')
  })

  it('dá a mesma chave nas duas ordens da dupla', () => {
    expect(personKey([123456, 654321])).toBe('123456::654321')
    expect(personKey([123456, 654321])).toBe(personKey([654321, 123456]))
  })
})

describe('pickCanonicalAthlete', () => {
  it('devolve undefined sem candidatos', () => {
    expect(pickCanonicalAthlete([], PAI)).toBeUndefined()
  })

  it('devolve o único candidato', () => {
    expect(pickCanonicalAthlete([cand('a')], PAI)).toBe('a')
  })

  it('não excluído vence excluído, mesmo sendo de outro perfil e cópia', () => {
    const excluido = cand('a', { deletedAt: new Date('2025-01-01') })
    const vivo = cand('z', { tenantId: FILHO, importedFromAthleteId: 'x' })
    expect(pickCanonicalAthlete([excluido, vivo], PAI)).toBe('z')
  })

  it('atleta do perfil do ranking vence original de outro perfil', () => {
    const doFilho = cand('a', { tenantId: FILHO })
    const doPai = cand('z', { tenantId: PAI, importedFromAthleteId: 'x' })
    expect(pickCanonicalAthlete([doFilho, doPai], PAI)).toBe('z')
  })

  it('original vence cópia de outro perfil', () => {
    const copia = cand('a', { tenantId: FILHO, importedFromAthleteId: 'x' })
    const original = cand('z', { tenantId: FILHO })
    expect(pickCanonicalAthlete([copia, original], PAI)).toBe('z')
  })

  it('empate desempata pelo menor id, em qualquer ordem de entrada', () => {
    const a = cand('a', { tenantId: FILHO })
    const b = cand('b', { tenantId: FILHO })
    expect(pickCanonicalAthlete([b, a], PAI)).toBe('a')
    expect(pickCanonicalAthlete([a, b], PAI)).toBe('a')
  })

  it('com todos excluídos ainda escolhe, pela mesma ordem', () => {
    const del = new Date('2025-01-01')
    const doFilho = cand('a', { tenantId: FILHO, deletedAt: del })
    const doPai = cand('z', { tenantId: PAI, deletedAt: del })
    expect(pickCanonicalAthlete([doFilho, doPai], PAI)).toBe('z')
  })

  it('não muta a lista recebida', () => {
    const lista = [cand('b'), cand('a')]
    pickCanonicalAthlete(lista, PAI)
    expect(lista.map((c) => c.id)).toEqual(['b', 'a'])
  })
})
