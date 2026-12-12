// Edição manual da primeira fase da eliminatória de grupos. Funções puras, testadas em knockout-layout.test.ts.
// A chave é uma lista de lados: `slots[p - 1]` é o lado 1 da partida p e `slots[n - p]`, o lado 2 (a mesma
// convenção da API). `null` é BYE.

import { sourceLabel, type BracketMatch, type SlotSource } from './bracket'

export type LayoutSlot = SlotSource | null

export function slotKey(slot: LayoutSlot): string {
  return slot ? `${slot.groupKey}:${slot.rank}` : 'bye'
}

export function layoutLabel(slot: LayoutSlot): string {
  return slot ? sourceLabel(slot) : 'BYE'
}

/** Lados da primeira fase, na ordem da chave. */
export function layoutOf(firstRound: readonly BracketMatch[]): LayoutSlot[] {
  const size = firstRound.length * 2
  const slots: LayoutSlot[] = new Array(size).fill(null)
  for (const m of firstRound) {
    slots[m.position - 1] = m.slot1Source ?? null
    slots[size - m.position] = m.slot2Source ?? null
  }
  return slots
}

/** Partida (1 = topo) e lado (1 ou 2) de cada índice da lista. */
export function slotPlace(index: number, size: number): { position: number; side: 1 | 2 } {
  return index < size / 2 ? { position: index + 1, side: 1 } : { position: size - index, side: 2 }
}

/** Índice do lado `side` da partida `position`. */
export function slotIndex(position: number, side: 1 | 2, size: number): number {
  return side === 1 ? position - 1 : size - position
}

/**
 * Põe a vaga `key` no lado `index`, trocando com quem a tinha (a lista usa sempre as mesmas vagas). Para BYE, troca
 * com um BYE de outra partida, se houver.
 */
export function setSlot(slots: readonly LayoutSlot[], index: number, key: string): LayoutSlot[] {
  if (slotKey(slots[index] ?? null) === key) return [...slots]
  const size = slots.length
  const holders = slots.map((_, i) => i).filter((i) => i !== index && slotKey(slots[i] ?? null) === key)
  const samePosition = slotPlace(index, size).position
  const holder = holders.find((i) => slotPlace(i, size).position !== samePosition) ?? holders[0]
  if (holder === undefined) return [...slots]
  const out = [...slots]
  out[holder] = slots[index] ?? null
  out[index] = slots[holder] ?? null
  return out
}

export type LayoutChange = { position: number; side: 1 | 2; before: string; after: string }

/** Lados que mudaram, na ordem das partidas. */
export function layoutChanges(before: readonly LayoutSlot[], after: readonly LayoutSlot[]): LayoutChange[] {
  const size = before.length
  const changes: LayoutChange[] = []
  for (let i = 0; i < size; i++) {
    if (slotKey(before[i] ?? null) === slotKey(after[i] ?? null)) continue
    changes.push({ ...slotPlace(i, size), before: layoutLabel(before[i] ?? null), after: layoutLabel(after[i] ?? null) })
  }
  return changes.sort((a, b) => a.position - b.position || a.side - b.side)
}

/** Vagas distintas da lista, para as opções: colocação, depois letra do grupo; BYE por último. */
export function layoutOptions(slots: readonly LayoutSlot[]): { key: string; label: string }[] {
  const seen = new Map<string, LayoutSlot>()
  for (const s of slots) seen.set(slotKey(s), s)
  return [...seen.entries()]
    .sort(([, a], [, b]) => (a === null ? 1 : b === null ? -1 : a.rank - b.rank || a.groupKey.localeCompare(b.groupKey)))
    .map(([key, s]) => ({ key, label: layoutLabel(s) }))
}

/** Partidas em que os dois lados são do mesmo grupo. */
export function sameGroupPositions(slots: readonly LayoutSlot[]): number[] {
  const size = slots.length
  const out: number[] = []
  for (let p = 1; p <= size / 2; p++) {
    const a = slots[p - 1]
    const b = slots[size - p]
    if (a && b && a.groupKey === b.groupKey) out.push(p)
  }
  return out
}

/** Partidas com BYE dos dois lados (a API recusa). */
export function emptyPositions(slots: readonly LayoutSlot[]): number[] {
  const size = slots.length
  const out: number[] = []
  for (let p = 1; p <= size / 2; p++) if (slots[p - 1] === null && slots[size - p] === null) out.push(p)
  return out
}

// Horário e quadra da primeira fase, editados junto com a chave.

/** Data/hora e quadra no formato dos campos (`datetime-local` na hora local; quadra como texto). */
export type MatchTime = { at: string; court: string }

export type ScheduleConflict =
  | { kind: 'courts'; at: string; positions: number[]; count: number; limit: number }
  | { kind: 'court'; at: string; positions: number[]; court: number }
  | { kind: 'group'; at: string; positions: number[]; groupKey: string }

function toLocalInput(iso: string): string {
  const d = new Date(iso)
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16)
}

/** Horário e quadra de cada partida da primeira fase, por posição. */
export function timesOf(firstRound: readonly BracketMatch[]): Record<number, MatchTime> {
  return Object.fromEntries(firstRound.map((m) => [m.position, {
    at: m.scheduledAt ? toLocalInput(m.scheduledAt) : '',
    court: m.courtNumber ? String(m.courtNumber) : '',
  }]))
}

/** Posições com W.O. (um lado BYE e o outro não): não se jogam e não têm horário. */
export function byePositions(slots: readonly LayoutSlot[]): number[] {
  const size = slots.length
  const out: number[] = []
  for (let p = 1; p <= size / 2; p++) if ((slots[p - 1] === null) !== (slots[size - p] === null)) out.push(p)
  return out
}

export function timeLabel(time: MatchTime | null): string {
  if (!time || !time.at) return 'sem horário'
  const when = new Date(time.at).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })
  return time.court ? `${when}, quadra ${time.court}` : when
}

export type TimeChange = { position: number; before: string; after: string }

/** Partidas cujo horário ou quadra mudou. Partida que vira W.O. perde o horário (a API faz o mesmo). */
export function timeChanges(
  before: Record<number, MatchTime>, after: Record<number, MatchTime>, byes: readonly number[],
): TimeChange[] {
  const out: TimeChange[] = []
  for (const key of Object.keys(before)) {
    const position = Number(key)
    const was = before[position] ?? null
    const now = byes.includes(position) ? null : after[position] ?? null
    if ((was?.at ?? '') === (now?.at ?? '') && (was?.court ?? '') === (now?.court ?? '')) continue
    out.push({ position, before: timeLabel(was), after: timeLabel(now) })
  }
  return out.sort((a, b) => a.position - b.position)
}

/** Corpo `schedule` da API: só as partidas jogáveis que mudaram. */
export function scheduleBody(
  before: Record<number, MatchTime>, after: Record<number, MatchTime>, byes: readonly number[],
): { position: number; scheduledAt: string | null; courtNumber: number | null }[] {
  return timeChanges(before, after, byes)
    .filter((c) => !byes.includes(c.position))
    .map(({ position }) => {
      const now = after[position] ?? { at: '', court: '' }
      return { position, scheduledAt: now.at ? new Date(now.at).toISOString() : null, courtNumber: now.court ? Number(now.court) : null }
    })
}

export function conflictText(c: ScheduleConflict): string {
  const when = new Date(c.at).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })
  const matches = `partida${c.positions.length > 1 ? 's' : ''} ${c.positions.join(', ')}`
  if (c.kind === 'courts') return `${when}: ${c.count} partidas no mesmo horário e só ${c.limit} quadra(s) (${matches}).`
  if (c.kind === 'court') return `${when}: a quadra ${c.court} já tem outra partida nesse horário (${matches}).`
  return `${when}: ${matches} recebe(m) atletas do Grupo ${c.groupKey}, que ainda tem jogo nesse horário.`
}

/** Partida que já começou: em andamento, com resultado ou W.O. lançado (os dois lados presentes; W.O. de chave tem um lado só). */
export function isStartedMatch(m: Pick<BracketMatch, 'status' | 'registration1Id' | 'registration2Id'>): boolean {
  return m.status === 'in_progress' || m.status === 'completed' || m.status === 'retired' ||
    (m.status === 'walkover' && !!m.registration1Id && !!m.registration2Id)
}

/**
 * Posições da primeira fase que não podem mudar: a partida já começou ou a da rodada seguinte que ela alimenta
 * (as duas posições vizinhas dão na mesma partida) já começou. Mesma regra da API.
 */
export function lockedPositions(treeMatches: readonly BracketMatch[], firstRound: number): number[] {
  const first = treeMatches.filter((m) => m.round === firstRound)
  const second = treeMatches.filter((m) => m.round === firstRound - 1)
  return first
    .filter((m) => isStartedMatch(m) || second.some((n) => n.position === Math.ceil(m.position / 2) && isStartedMatch(n)))
    .map((m) => m.position)
    .sort((a, b) => a - b)
}
