import { maxQualifierSlotsFor } from '@birdie-atlas/validators'

// Vagas reservadas para colocados de outra categoria. Funções puras: o service grava o que elas decidem.

export interface CategoryRef {
  id: string
  tournamentId: string
  discipline: string
  drawType: string
  deleted: boolean
}

export interface QualifierConfigInput {
  destination: CategoryRef
  /** null = origem não encontrada. */
  source: CategoryRef | null
  count: number
  /** Origem configurada de uma categoria, para detectar ciclo. */
  sourceOf: (categoryId: string) => string | null
  /** O destino já tem chave sorteada. */
  hasDraw: boolean
}

export interface QualifierConfigBlock {
  status: 409 | 422
  code: 'CATEGORY_HAS_DRAW' | 'QUALIFIER_SOURCE_INVALID' | 'QUALIFIER_SLOTS_FORMAT' | 'QUALIFIER_COUNT_TOO_HIGH' | 'QUALIFIER_CYCLE'
  error: string
}

/** Primeiro motivo que impede a configuração de vagas, ou `null` se ela vale. */
export function validateQualifierConfig(input: QualifierConfigInput): QualifierConfigBlock | null {
  const { destination: dest, source, count, sourceOf, hasDraw } = input
  if (hasDraw) return { status: 409, code: 'CATEGORY_HAS_DRAW', error: 'A categoria já tem chave sorteada e não recebe vagas de outra categoria.' }
  if (!source || source.id === dest.id || source.tournamentId !== dest.tournamentId || source.discipline !== dest.discipline || source.deleted) {
    return { status: 422, code: 'QUALIFIER_SOURCE_INVALID', error: 'A categoria de origem precisa ser outra categoria do mesmo torneio e da mesma disciplina.' }
  }
  if (dest.drawType !== 'single_elimination') {
    return { status: 422, code: 'QUALIFIER_SLOTS_FORMAT', error: 'Vagas de outra categoria só valem para eliminatória simples.' }
  }
  const limit = maxQualifierSlotsFor(source.drawType)
  if (count > limit) return { status: 422, code: 'QUALIFIER_COUNT_TOO_HIGH', error: `O formato da categoria de origem comporta no máximo ${limit} vaga(s).` }
  const seen = new Set<string>()
  let cursor: string | null = source.id
  while (cursor !== null && !seen.has(cursor)) {
    if (cursor === dest.id) return { status: 409, code: 'QUALIFIER_CYCLE', error: 'Essa origem fecha um ciclo de vagas entre categorias.' }
    seen.add(cursor)
    cursor = sourceOf(cursor)
  }
  return null
}

/** Colocações a criar (1..count que faltam) e a remover (as que passam de count). */
export function diffQualifierPlacements(existing: number[], count: number): { create: number[]; remove: number[] } {
  const have = new Set(existing)
  const create: number[] = []
  for (let placement = 1; placement <= count; placement++) if (!have.has(placement)) create.push(placement)
  const remove = existing.filter((placement) => placement > count).sort((a, b) => a - b)
  return { create, remove }
}

export interface QualifierPlacementInfo {
  placement: number
  /** Colocação empatada: indefinida. */
  tied?: boolean
  /** Simples. */
  athleteId?: string | null
  /** Duplas. */
  pairId?: string | null
  athleteIds?: string[]
  participantName?: string
}

export interface QualifierSlotInput {
  registrationId: string
  /** Categoria destino da vaga. */
  categoryId: string
  placement: number
  /** void = bye. */
  state: 'open' | 'filled' | 'void'
  /** Quem ocupa a vaga 'filled': athleteId (simples) ou pairId (duplas). */
  filledWith?: string | null
  /** Preenchida: 1ª partida não pending. Bye: destino já tem chave. */
  locked: boolean
}

export type QualifierAction =
  | { type: 'unfill'; registrationId: string }
  | { type: 'reopen'; registrationId: string }
  | { type: 'fill'; registrationId: string; athleteId?: string; pairId?: string }
  | { type: 'void'; registrationId: string; reason: 'already_registered' | 'placement_undefined'; participantName?: string }

export interface QualifierFillInput {
  originFinished: boolean
  isDoubles: boolean
  placements: QualifierPlacementInfo[]
  slots: QualifierSlotInput[]
  /** Atletas já inscritos em cada categoria destino, sem as vagas da mesma origem. */
  takenAthleteIdsByCategory: Map<string, Set<string>>
}

type Want =
  | { kind: 'open' }
  | { kind: 'void'; reason: 'already_registered' | 'placement_undefined'; participantName?: string }
  | { kind: 'fill'; occupant: string; target: { athleteId: string } | { pairId: string } }

function wantFor(slot: QualifierSlotInput, input: QualifierFillInput): Want {
  const info = input.placements.find((p) => p.placement === slot.placement)
  if (!input.originFinished || !info) return { kind: 'open' }
  if (info.tied) return { kind: 'void', reason: 'placement_undefined' }
  if (input.isDoubles) {
    if (!info.pairId) return { kind: 'open' }
    const taken = input.takenAthleteIdsByCategory.get(slot.categoryId)
    if (taken && (info.athleteIds ?? []).some((id) => taken.has(id))) {
      return { kind: 'void', reason: 'already_registered', participantName: info.participantName }
    }
    return { kind: 'fill', occupant: info.pairId, target: { pairId: info.pairId } }
  }
  if (!info.athleteId) return { kind: 'open' }
  const taken = input.takenAthleteIdsByCategory.get(slot.categoryId)
  if (taken?.has(info.athleteId)) {
    return { kind: 'void', reason: 'already_registered', participantName: info.participantName }
  }
  return { kind: 'fill', occupant: info.athleteId, target: { athleteId: info.athleteId } }
}

function actionFor(registrationId: string, want: Exclude<Want, { kind: 'open' }>): QualifierAction {
  if (want.kind === 'void') {
    return want.participantName === undefined
      ? { type: 'void', registrationId, reason: want.reason }
      : { type: 'void', registrationId, reason: want.reason, participantName: want.participantName }
  }
  return { type: 'fill', registrationId, ...want.target }
}

/** O que mudar nas vagas de uma categoria destino. Desfazer vem antes; depois, preencher ou marcar bye. */
export function planQualifierFill(input: QualifierFillInput): QualifierAction[] {
  const unfills: QualifierAction[] = []
  const rest: QualifierAction[] = []
  for (const slot of input.slots) {
    const want = wantFor(slot, input)
    if (slot.state === 'open') {
      if (want.kind !== 'open') rest.push(actionFor(slot.registrationId, want))
      continue
    }
    if (slot.locked) continue
    if (slot.state === 'void') {
      if (want.kind === 'fill') rest.push(actionFor(slot.registrationId, want))
      // Bye que dependia da origem (colocação indefinida, ou já inscrito que saiu): a vaga volta a ficar em aberto.
      if (want.kind === 'open') rest.push({ type: 'reopen', registrationId: slot.registrationId })
      continue
    }
    if (want.kind === 'fill' && slot.filledWith === want.occupant) continue
    unfills.push({ type: 'unfill', registrationId: slot.registrationId })
    if (want.kind !== 'open') rest.push(actionFor(slot.registrationId, want))
  }
  return [...unfills, ...rest]
}
