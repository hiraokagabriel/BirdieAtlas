import type { QueueMatch } from './live'

// Filtro das súmulas por dia e intervalo de horário (ex.: das 10:00 às 11:00). Funções puras, testadas em scoresheet-range.test.ts.

export interface ScoresheetRange {
  /** AAAA-MM-DD; vazio = todos os dias. */
  day: string
  /** HH:MM; vazio = sem limite. */
  from: string
  to: string
}

export const NO_RANGE: ScoresheetRange = { day: '', from: '', to: '' }

const DAY = /^\d{4}-\d{2}-\d{2}$/
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/

const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value)?.trim() ?? ''

/** Lê `dia`, `de` e `ate` da URL; valor fora do formato é ignorado. */
export function parseRange(search: Record<string, string | string[] | undefined>): ScoresheetRange {
  const day = first(search['dia'])
  const from = first(search['de'])
  const to = first(search['ate'])
  return { day: DAY.test(day) ? day : '', from: TIME.test(from) ? from : '', to: TIME.test(to) ? to : '' }
}

export const hasRange = (r: ScoresheetRange) => r.day !== '' || r.from !== '' || r.to !== ''

/** Intervalo invertido (início depois do fim) nunca casa com nada: a tela avisa em vez de listar vazio. */
export const isInvertedRange = (r: ScoresheetRange) => r.from !== '' && r.to !== '' && r.from > r.to

/** Dia e hora de `iso` no fuso `timeZone`. */
function localParts(iso: string, timeZone: string): { day: string; time: string } {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date(iso))
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? ''
  return { day: `${get('year')}-${get('month')}-${get('day')}`, time: `${get('hour')}:${get('minute')}` }
}

/**
 * Partidas dentro do intervalo: início inclusive, fim exclusive (das 10:00 às 11:00 pega 10:00 e 10:30, não 11:00, que
 * abre a faixa seguinte). Com algum filtro, partida sem horário fica de fora.
 */
export function filterByRange(queue: readonly QueueMatch[], range: ScoresheetRange, timeZone: string): QueueMatch[] {
  if (!hasRange(range)) return [...queue]
  return queue.filter((m) => {
    if (!m.scheduledAt) return false
    const { day, time } = localParts(m.scheduledAt, timeZone)
    if (range.day && day !== range.day) return false
    if (range.from && time < range.from) return false
    if (range.to && time >= range.to) return false
    return true
  })
}

/** `?abertos=1`: inclui as partidas que ainda aguardam um dos lados (súmula em branco para preencher à caneta). */
export function parseIncludeOpen(search: Record<string, string | string[] | undefined>): boolean {
  return first(search['abertos']) === '1'
}

/** Partida com algum lado ainda indefinido. */
export const isOpenMatch = (m: QueueMatch) => m.ready === false || m.participant1 === '' || m.participant2 === ''

/**
 * Ordem de impressão: com horário, por horário e quadra (como já vem); sem horário no fim, por categoria, da primeira
 * fase para a final e pela posição na chave, para a pilha sair na ordem em que a chave será jogada.
 */
export function orderForPrint(queue: readonly QueueMatch[]): QueueMatch[] {
  const timed = queue.filter((m) => m.scheduledAt)
  const untimed = queue
    .filter((m) => !m.scheduledAt)
    .sort((a, b) => a.categoryName.localeCompare(b.categoryName, 'pt-BR') || b.round - a.round || a.position - b.position)
  return [...timed, ...untimed]
}

/** Título da fase na súmula: "Oitavas de final 3" na eliminatória (a posição na chave identifica o jogo quando os nomes estão em branco); a final e as demais fases ficam como estão. */
export function sheetRoundTitle(m: Pick<QueueMatch, 'roundLabel' | 'round' | 'position' | 'stage'>): string {
  // Eliminação simples grava `stage` nulo: numera pelo rótulo da fase, nunca grupos, rodadas livres, 3º lugar nem grande final.
  const skipped = m.stage === 'group' || m.stage === 'third_place' || /^(Grupo|Rodada|Grande|Disputa)/.test(m.roundLabel)
  const numbered = m.round > 1 && !skipped
  return numbered ? `${m.roundLabel} ${m.position}` : m.roundLabel
}

export const BLANK_PHASES = [
  { key: 'oitavas', label: 'Oitavas de final', round: 4, count: 8 },
  { key: 'quartas', label: 'Quartas de final', round: 3, count: 4 },
  { key: 'semifinal', label: 'Semifinal', round: 2, count: 2 },
  { key: 'final', label: 'Final', round: 1, count: 1 },
  { key: 'terceiro', label: 'Disputa de 3º lugar', round: 1, count: 1 },
] as const

export interface BlankRequest { category: string; phase: (typeof BLANK_PHASES)[number]['key']; count: number }

/** Lê `branco` (nome da categoria), `fase` e `qtd` (1 a 64; padrão da fase) da URL; incompleto ou inválido devolve `null`. */
export function parseBlankRequest(search: Record<string, string | string[] | undefined>): BlankRequest | null {
  const category = first(search['branco'])
  const phase = BLANK_PHASES.find((p) => p.key === first(search['fase']))
  if (!category || !phase) return null
  const qty = Number(first(search['qtd']))
  const count = Number.isInteger(qty) && qty >= 1 && qty <= 64 ? qty : phase.count
  return { category, phase: phase.key, count }
}

/** Súmulas sem nomes (nem horário nem quadra) de uma fase de uma categoria, numeradas, para preencher à caneta. */
export function blankSheets(tournamentId: string, request: BlankRequest): QueueMatch[] {
  const phase = BLANK_PHASES.find((p) => p.key === request.phase)!
  return Array.from({ length: request.count }, (_, i) => ({
    matchId: `branco-${request.phase}-${i + 1}`,
    tournamentId,
    categoryId: '',
    categoryName: request.category,
    discipline: '',
    drawId: '',
    round: phase.round,
    roundLabel: phase.label,
    position: i + 1,
    courtNumber: null,
    scheduledAt: null,
    participant1: '',
    participant2: '',
    checkedIn1: false,
    checkedIn2: false,
    ready: false,
    stage: null,
  }))
}
