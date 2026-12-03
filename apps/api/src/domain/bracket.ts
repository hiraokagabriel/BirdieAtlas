import { randomUUID } from 'crypto'

// Pure single-elimination bracket helpers shared by the draws routes and the seed.
// Rounds count down to the final: round N is the first phase, round 1 is the final.

export type MatchDef = {
  id: string
  drawId: string
  round: number
  position: number
  registration1Id: string | null
  registration2Id: string | null
  nextMatchId: string | null
  status: 'pending' | 'walkover'
  /** Rótulo da fase quando não é o padrão de eliminação simples (ver roundLabel em schedule.ts). */
  roundLabel?: string | null
  /** Grupos + eliminatória: letra do grupo e fase da partida. */
  groupKey?: string | null
  stage?: 'group' | 'knockout' | 'swiss' | 'winners' | 'losers' | 'grand_final' | 'grand_final_reset' | null
  /** Eliminação dupla: slot (1 ou 2) que o vencedor ocupa em `nextMatchId`; e para onde cai o perdedor. */
  nextSlot?: number | null
  loserNextMatchId?: string | null
  loserNextSlot?: number | null
}

export function getSlotForPosition(position: number): 'registration1Id' | 'registration2Id' {
  return position % 2 === 1 ? 'registration1Id' : 'registration2Id'
}

function shuffle<T>(arr: T[]): T[] {
  const a = [...arr]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

export function buildSlots(
  confirmed: { id: string; seed: number | null }[],
  mode: 'random' | 'seeded',
): (string | null)[] {
  const bracketSize = Math.pow(2, Math.ceil(Math.log2(confirmed.length)))
  const slots: (string | null)[] = new Array(bracketSize).fill(null)

  if (mode === 'random') {
    const shuffled = shuffle(confirmed)
    for (let i = 0; i < shuffled.length; i++) slots[i] = shuffled[i].id
    return slots
  }

  const seeded   = confirmed.filter((r) => r.seed !== null).sort((a, b) => a.seed! - b.seed!)
  const unseeded = shuffle(confirmed.filter((r) => r.seed === null))

  const half    = bracketSize / 2
  const quarter = bracketSize / 4

  const seededPositions: number[] = [
    0,
    bracketSize - 1,
    ...shuffle([half - 1, half]),
    ...shuffle([quarter - 1, quarter, 3 * quarter - 1, 3 * quarter]),
  ]

  for (let i = 0; i < seeded.length && i < seededPositions.length; i++) {
    slots[seededPositions[i]] = seeded[i].id
  }

  let ui = 0
  for (let i = 0; i < bracketSize && ui < unseeded.length; i++) {
    if (slots[i] === null) { slots[i] = unseeded[ui].id; ui++ }
  }

  return slots
}

/**
 * Reposiciona as vagas de outra categoria para que cada uma enfrente um inscrito real (nem outra vaga, nem bye).
 * Só sai do lugar a vaga mal colocada, trocando com um inscrito comum sem cabeça que enfrente um inscrito real:
 * o resto do sorteio fica como está. Cabeças de chave ficam onde estão. `null` quando não há como.
 * `qualifierIds` tem de estar em `slots`. `rng` escolhe entre as trocas possíveis (injetável nos testes).
 */
export function placeQualifierSlots(
  slots: (string | null)[],
  qualifierIds: string[],
  seededIds: string[],
  rng: () => number = Math.random,
): (string | null)[] | null {
  const n = slots.length
  const qualifiers = new Set(qualifierIds)
  const seeds = new Set(seededIds)
  const out = [...slots]
  // A primeira fase põe a posição i contra a n-1-i.
  const opponent = (i: number) => n - 1 - i
  const isRealOpponent = (id: string | null) => id !== null && !qualifiers.has(id)
  const isSwappable = (i: number) => out[i] !== null && !qualifiers.has(out[i]!) && !seeds.has(out[i]!)

  for (let i = 0; i < n; i++) {
    const id = out[i]
    if (id === null || !qualifiers.has(id) || isRealOpponent(out[opponent(i)])) continue
    const candidates: number[] = []
    for (let k = 0; k < n; k++) {
      if (k !== i && k !== opponent(i) && isSwappable(k) && isRealOpponent(out[opponent(k)])) candidates.push(k)
    }
    if (!candidates.length) return null
    const k = candidates[Math.floor(rng() * candidates.length)]!
    ;[out[i], out[k]] = [out[k], out[i]]
  }
  return out
}

export function buildMatchDefs(drawId: string, slots: (string | null)[]): MatchDef[] {
  const bracketSize = slots.length
  const numRounds   = Math.log2(bracketSize)

  const matchDefs: MatchDef[] = []

  for (let round = numRounds; round >= 1; round--) {
    const count = Math.pow(2, round - 1)
    for (let pos = 1; pos <= count; pos++) {
      matchDefs.push({ id: randomUUID(), drawId, round, position: pos, registration1Id: null, registration2Id: null, nextMatchId: null, status: 'pending' })
    }
  }

  const firstRoundMatches = matchDefs.filter((m) => m.round === numRounds)
  for (const fm of firstRoundMatches) {
    fm.registration1Id = slots[fm.position - 1] ?? null
    fm.registration2Id = slots[bracketSize - fm.position] ?? null
  }

  for (const match of matchDefs) {
    if (match.round === 1) continue
    const next = matchDefs.find((m) => m.round === match.round - 1 && m.position === Math.ceil(match.position / 2))
    if (next) match.nextMatchId = next.id
  }

  const propagatedMatchIds = new Set<string>()

  const roundsDesc = [...new Set(matchDefs.map((m) => m.round))].sort((a, b) => b - a)
  for (const round of roundsDesc) {
    for (const match of matchDefs.filter((m) => m.round === round)) {
      if (propagatedMatchIds.has(match.id)) continue

      const isBye = match.registration1Id === null || match.registration2Id === null
      const hasAny = match.registration1Id !== null || match.registration2Id !== null
      if (!isBye || !hasAny) continue

      match.status = 'walkover'
      const winnerRegId = match.registration1Id ?? match.registration2Id!

      if (match.nextMatchId) {
        const next = matchDefs.find((m) => m.id === match.nextMatchId)
        if (next) {
          const slot = getSlotForPosition(match.position)
          next[slot] = winnerRegId
          propagatedMatchIds.add(next.id)
        }
      }
    }
  }

  return matchDefs
}
