import { describe, expect, it } from 'vitest'
import {
  diffQualifierPlacements,
  planQualifierFill,
  validateQualifierConfig,
  type QualifierAction,
  type QualifierPlacementInfo,
  type QualifierSlotInput,
} from './qualifier-slots.js'

/*
 * CONTRATO que o implementador deve seguir (apps/api/src/domain/qualifier-slots.ts, funções puras):
 *
 * type CategoryRef = { id: string; tournamentId: string; discipline: string; drawType: string; deleted: boolean }
 *
 * validateQualifierConfig(input: {
 *   destination: CategoryRef
 *   source: CategoryRef | null          // null = origem não encontrada
 *   count: number
 *   sourceOf: (categoryId: string) => string | null   // origem configurada de uma categoria (para ciclo)
 *   hasDraw: boolean                    // destino já tem chave
 * }): { status: 409 | 422; code: string; error: string } | null
 *   Ordem: CATEGORY_HAS_DRAW (409) > QUALIFIER_SOURCE_INVALID (422: null, mesma categoria, outro torneio,
 *   outra disciplina, excluída) > QUALIFIER_SLOTS_FORMAT (422: destino != single_elimination)
 *   > QUALIFIER_COUNT_TOO_HIGH (422: count > maxQualifierSlotsFor(source.drawType)) > QUALIFIER_CYCLE (409,
 *   seguindo sourceOf a partir de source.id até achar destination.id).
 *
 * diffQualifierPlacements(existing: number[], count: number): { create: number[]; remove: number[] }
 *   create = colocações 1..count que faltam; remove = existentes > count; ambos em ordem crescente.
 *
 * type QualifierPlacementInfo = {
 *   placement: number
 *   tied?: boolean                      // colocação empatada: indefinida
 *   athleteId?: string | null           // simples
 *   pairId?: string | null              // duplas
 *   athleteIds?: string[]               // duplas: atletas da dupla
 *   participantName?: string
 * }
 * type QualifierSlotInput = {
 *   registrationId: string
 *   categoryId: string                  // categoria destino da vaga
 *   placement: number
 *   state: 'open' | 'filled' | 'void'   // void = bye
 *   filledWith?: string | null          // athleteId (simples) ou pairId (duplas) de quem ocupa a vaga 'filled'
 *   locked: boolean                     // preenchida: 1ª partida não pending; bye: destino já tem chave
 * }
 * type QualifierAction =
 *   | { type: 'unfill'; registrationId: string }
 *   | { type: 'reopen'; registrationId: string }   // bye destravado que a origem não sustenta mais: vaga aberta
 *   | { type: 'fill'; registrationId: string; athleteId?: string; pairId?: string }
 *   | { type: 'void'; registrationId: string; reason: 'already_registered' | 'placement_undefined'; participantName?: string }
 *
 * planQualifierFill(input: {
 *   originFinished: boolean
 *   isDoubles: boolean
 *   placements: QualifierPlacementInfo[]
 *   slots: QualifierSlotInput[]         // na ordem de colocação
 *   takenAthleteIdsByCategory: Map<string, Set<string>>  // por categoryId destino, sem vagas da mesma origem
 * }): QualifierAction[]
 *   Ordem da saída: todos os unfill (ordem dos slots), depois fill/void (ordem dos slots).
 *   Slot 'filled' destravado cujo ocupante já é o desejado: sem ação (idempotente).
 *   Slot 'void' destravado que continuaria void: sem ação.
 */

type Ref = Parameters<typeof validateQualifierConfig>[0]['destination']
type Cfg = Parameters<typeof validateQualifierConfig>[0]

const ref = (over: Partial<Ref> = {}): Ref => ({
  id: 'dest', tournamentId: 't1', discipline: 'MS', drawType: 'single_elimination', deleted: false, ...over,
})
const cfg = (over: Partial<Cfg> = {}): Cfg => ({
  destination: ref(),
  source: ref({ id: 'src' }),
  count: 2,
  sourceOf: () => null,
  hasDraw: false,
  ...over,
})

describe('validateQualifierConfig', () => {
  it('configuração válida passa', () => {
    expect(validateQualifierConfig(cfg())).toBeNull()
  })

  it('destino com chave: 409 CATEGORY_HAS_DRAW', () => {
    expect(validateQualifierConfig(cfg({ hasDraw: true }))).toMatchObject({ status: 409, code: 'CATEGORY_HAS_DRAW' })
  })

  it('origem ausente, mesma categoria, outro torneio, outra disciplina ou excluída: 422 QUALIFIER_SOURCE_INVALID', () => {
    for (const source of [null, ref(), ref({ id: 'src', tournamentId: 't2' }), ref({ id: 'src', discipline: 'WS' }), ref({ id: 'src', deleted: true })]) {
      expect(validateQualifierConfig(cfg({ source }))).toMatchObject({ status: 422, code: 'QUALIFIER_SOURCE_INVALID' })
    }
  })

  it('destino que não é single_elimination: 422 QUALIFIER_SLOTS_FORMAT', () => {
    expect(validateQualifierConfig(cfg({ destination: ref({ drawType: 'round_robin' }) }))).toMatchObject({ status: 422, code: 'QUALIFIER_SLOTS_FORMAT' })
  })

  it('count acima do que o formato da origem comporta: 422 QUALIFIER_COUNT_TOO_HIGH', () => {
    expect(validateQualifierConfig(cfg({ count: 3 }))).toMatchObject({ status: 422, code: 'QUALIFIER_COUNT_TOO_HIGH' })
    expect(validateQualifierConfig(cfg({ count: 4, source: ref({ id: 'src', drawType: 'double_elimination' }) }))).toBeNull()
    expect(validateQualifierConfig(cfg({ count: 5, source: ref({ id: 'src', drawType: 'double_elimination' }) }))).toMatchObject({ code: 'QUALIFIER_COUNT_TOO_HIGH' })
    expect(validateQualifierConfig(cfg({ count: 8, source: ref({ id: 'src', drawType: 'swiss' }) }))).toBeNull()
  })

  it('ciclo direto ou indireto: 409 QUALIFIER_CYCLE', () => {
    expect(validateQualifierConfig(cfg({ sourceOf: (id) => (id === 'src' ? 'dest' : null) }))).toMatchObject({ status: 409, code: 'QUALIFIER_CYCLE' })
    const chain: Record<string, string> = { src: 'mid', mid: 'dest' }
    expect(validateQualifierConfig(cfg({ sourceOf: (id) => chain[id] ?? null }))).toMatchObject({ status: 409, code: 'QUALIFIER_CYCLE' })
  })
})

describe('diffQualifierPlacements', () => {
  it('sem vagas existentes cria 1..count', () => {
    expect(diffQualifierPlacements([], 2)).toEqual({ create: [1, 2], remove: [] })
  })
  it('aumentar cria só as que faltam', () => {
    expect(diffQualifierPlacements([1, 2], 4)).toEqual({ create: [3, 4], remove: [] })
  })
  it('diminuir remove as que passam do count', () => {
    expect(diffQualifierPlacements([1, 2, 3, 4], 2)).toEqual({ create: [], remove: [3, 4] })
  })
  it('igual não muda nada; count 0 remove todas', () => {
    expect(diffQualifierPlacements([1, 2], 2)).toEqual({ create: [], remove: [] })
    expect(diffQualifierPlacements([1, 2], 0)).toEqual({ create: [], remove: [1, 2] })
  })
})

describe('planQualifierFill', () => {
  const champ: QualifierPlacementInfo = { placement: 1, athleteId: 'a1', participantName: 'Ana' }
  const vice: QualifierPlacementInfo = { placement: 2, athleteId: 'a2', participantName: 'Bia' }
  const open = (placement: number): QualifierSlotInput => ({ registrationId: `s${placement}`, categoryId: 'dest', placement, state: 'open', locked: false })
  const filled = (placement: number, filledWith: string, locked = false): QualifierSlotInput => ({ registrationId: `s${placement}`, categoryId: 'dest', placement, state: 'filled', filledWith, locked })
  const bye = (placement: number, locked = false): QualifierSlotInput => ({ registrationId: `s${placement}`, categoryId: 'dest', placement, state: 'void', locked })
  const plan = (over: Partial<Parameters<typeof planQualifierFill>[0]> = {}): QualifierAction[] =>
    planQualifierFill({
      originFinished: true,
      isDoubles: false,
      placements: [champ, vice],
      slots: [open(1), open(2)],
      takenAthleteIdsByCategory: new Map(),
      ...over,
    })

  it('origem não terminada: nada a fazer', () => {
    expect(plan({ originFinished: false })).toEqual([])
  })

  it('simples: preenche com athleteId', () => {
    expect(plan()).toEqual([
      { type: 'fill', registrationId: 's1', athleteId: 'a1' },
      { type: 'fill', registrationId: 's2', athleteId: 'a2' },
    ])
  })

  it('duplas: preenche com pairId', () => {
    const placements = [{ placement: 1, pairId: 'p1', athleteIds: ['a1', 'a3'], participantName: 'Ana/Cris' }]
    expect(plan({ isDoubles: true, placements, slots: [open(1)] })).toEqual([{ type: 'fill', registrationId: 's1', pairId: 'p1' }])
  })

  it('colocado já inscrito no destino: vaga vira bye already_registered', () => {
    const taken = new Map([['dest', new Set(['a1'])]])
    expect(plan({ slots: [open(1)], takenAthleteIdsByCategory: taken })).toEqual([
      { type: 'void', registrationId: 's1', reason: 'already_registered', participantName: 'Ana' },
    ])
  })

  it('dupla com atleta já inscrito em outra inscrição do destino: bye already_registered', () => {
    const placements = [{ placement: 1, pairId: 'p1', athleteIds: ['a1', 'a3'], participantName: 'Ana/Cris' }]
    const taken = new Map([['dest', new Set(['a3'])]])
    expect(plan({ isDoubles: true, placements, slots: [open(1)], takenAthleteIdsByCategory: taken })).toEqual([
      { type: 'void', registrationId: 's1', reason: 'already_registered', participantName: 'Ana/Cris' },
    ])
  })

  it('3º lugar empatado: bye placement_undefined', () => {
    expect(plan({ placements: [{ placement: 3, tied: true }], slots: [open(3)] })).toEqual([
      { type: 'void', registrationId: 's3', reason: 'placement_undefined' },
    ])
  })

  it('origem desfeita e vaga preenchida destravada: unfill', () => {
    expect(plan({ originFinished: false, slots: [filled(1, 'a1')] })).toEqual([{ type: 'unfill', registrationId: 's1' }])
  })

  it('vaga preenchida travada: nada, mesmo se a origem mudou', () => {
    expect(plan({ originFinished: false, slots: [filled(1, 'a1', true)] })).toEqual([])
    expect(plan({ placements: [{ ...champ, athleteId: 'novo' }], slots: [filled(1, 'a1', true)] })).toEqual([])
  })

  it('troca de campeão e vice: unfill nos dois, depois fill nos dois', () => {
    const swapped = [{ placement: 1, athleteId: 'a2', participantName: 'Bia' }, { placement: 2, athleteId: 'a1', participantName: 'Ana' }]
    expect(plan({ placements: swapped, slots: [filled(1, 'a1'), filled(2, 'a2')] })).toEqual([
      { type: 'unfill', registrationId: 's1' },
      { type: 'unfill', registrationId: 's2' },
      { type: 'fill', registrationId: 's1', athleteId: 'a2' },
      { type: 'fill', registrationId: 's2', athleteId: 'a1' },
    ])
  })

  it('bye destravado (destino sem chave) com colocado novo: fill', () => {
    expect(plan({ slots: [bye(1)], placements: [champ] })).toEqual([{ type: 'fill', registrationId: 's1', athleteId: 'a1' }])
  })

  it('bye travado (destino com chave): nada', () => {
    expect(plan({ slots: [bye(1, true)], placements: [champ] })).toEqual([])
  })

  it('bye destravado que a origem não sustenta mais (origem desfeita): reopen', () => {
    expect(plan({ originFinished: false, slots: [bye(1)] })).toEqual([{ type: 'reopen', registrationId: 's1' }])
  })

  it('bye destravado sem colocado correspondente (quem estava saiu da origem): reopen', () => {
    expect(plan({ slots: [bye(1)], placements: [] })).toEqual([{ type: 'reopen', registrationId: 's1' }])
  })

  it('idempotente: vaga já preenchida com o colocado certo não gera ação', () => {
    expect(plan({ slots: [filled(1, 'a1'), filled(2, 'a2')] })).toEqual([])
  })
})
