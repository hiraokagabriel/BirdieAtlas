import type { SlotSource } from './groups.js'

// Troca de lugar dos W.O. (byes) na primeira fase da eliminatória de grupos. Regra pura: o serviço carrega
// as partidas, chama `moveByes` e regrava as origens de vaga.

export interface FirstRoundSources {
  /** Posição da partida na primeira fase (1 = topo). */
  position: number
  slot1: SlotSource
  slot2: SlotSource
}

export type MoveByesResult = { ok: true; matches: FirstRoundSources[] } | { ok: false; error: string }

const sourcesOf = (m: FirstRoundSources) => [m.slot1, m.slot2].filter((s): s is NonNullable<SlotSource> => s !== null)

/** Melhor vaga: colocação menor; empate pela letra do grupo. */
function isBetter(a: NonNullable<SlotSource>, b: NonNullable<SlotSource>): boolean {
  return a.rank !== b.rank ? a.rank < b.rank : a.groupKey < b.groupKey
}

/**
 * Passa os W.O. para as partidas `byePositions` (mesma quantidade de hoje). Cada partida que ganha W.O. fica só com
 * a melhor das suas duas vagas, e a pior vai para a partida que perdeu o W.O. (que jogava sozinha), no lado vazio.
 */
export function moveByes(firstRound: readonly FirstRoundSources[], byePositions: readonly number[]): MoveByesResult {
  const byPosition = new Map(firstRound.map((m) => [m.position, { ...m }]))
  if (firstRound.some((m) => sourcesOf(m).length === 0)) {
    return { ok: false, error: 'Há partida da primeira fase sem nenhuma vaga de grupo.' }
  }
  const want = new Set(byePositions)
  if (want.size !== byePositions.length || [...want].some((p) => !byPosition.has(p))) {
    return { ok: false, error: 'Posição de W.O. inválida ou repetida.' }
  }
  const current = firstRound.filter((m) => sourcesOf(m).length === 1).map((m) => m.position)
  if (want.size !== current.length) {
    return { ok: false, error: `A chave tem ${current.length} W.O.: escolha exatamente ${current.length}.` }
  }
  const gained = [...want].filter((p) => !current.includes(p)).sort((a, b) => a - b)
  const lost = current.filter((p) => !want.has(p)).sort((a, b) => a - b)

  gained.forEach((gainedPosition, i) => {
    const g = byPosition.get(gainedPosition)!
    const l = byPosition.get(lost[i]!)!
    const keepSlot1 = isBetter(g.slot1!, g.slot2!)
    const moved = keepSlot1 ? g.slot2 : g.slot1
    if (keepSlot1) g.slot2 = null
    else g.slot1 = null
    if (l.slot1 === null) l.slot1 = moved
    else l.slot2 = moved
  })
  return { ok: true, matches: firstRound.map((m) => byPosition.get(m.position)!) }
}

const keyOf = (s: SlotSource) => (s ? `${s.groupKey}:${s.rank}` : 'bye')

/**
 * Confere uma disposição manual das vagas da primeira fase (`slots[p - 1]` é o lado 1 da partida p; `slots[n - p]`, o lado 2).
 * Tem de usar exatamente as mesmas vagas de hoje (mesmos grupos e colocações, mesma quantidade de BYE) e nenhuma
 * partida pode ficar sem vaga. Devolve a mensagem do problema ou `null`.
 */
export function checkLayout(current: readonly SlotSource[], next: readonly SlotSource[]): string | null {
  if (current.length !== next.length) return `A chave tem ${current.length} lados na primeira fase, e vieram ${next.length}.`
  const count = (list: readonly SlotSource[]) => {
    const map = new Map<string, number>()
    for (const s of list) map.set(keyOf(s), (map.get(keyOf(s)) ?? 0) + 1)
    return map
  }
  const have = count(current)
  const want = count(next)
  for (const key of new Set([...have.keys(), ...want.keys()])) {
    if ((have.get(key) ?? 0) !== (want.get(key) ?? 0)) return 'As vagas devem ser as mesmas de hoje: cada colocação de grupo e cada BYE aparece a mesma quantidade de vezes.'
  }
  const size = next.length
  for (let p = 1; p <= size / 2; p++) {
    if (next[p - 1] === null && next[size - p] === null) return `A partida ${p} ficou sem nenhuma vaga (BYE contra BYE).`
  }
  return null
}
