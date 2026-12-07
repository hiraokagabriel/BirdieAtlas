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
