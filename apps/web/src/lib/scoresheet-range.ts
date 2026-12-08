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
