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
  stage?: 'group' | 'knockout' | 'swiss' | 'winners' | 'losers' | 'grand_final' | 'grand_final_reset' | 'third_place' | null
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

/**
 * Slot de cada cabeça na chave (`out[r - 1]` é o slot do r-ésimo). Ordem padrão: 1 x n, 4 x 5, 2 x n-1, 3 x n-2...
 * Com o pareamento da primeira fase (slot i contra n-1-i), cabeças 1 e 2 só se enfrentam na final, e os byes
 * caem nas cabeças mais baixas, nunca dois byes no mesmo confronto.
 */
export function seedRankSlots(bracketSize: number): number[] {
  let order = [1];
  while (order.length < bracketSize) {
    const m = order.length * 2;
    order = order.flatMap((s) => [s, m + 1 - s]);
  }
  const out = new Array<number>(bracketSize);
  order.forEach((seed, j) => {
    out[seed - 1] = j % 2 === 0 ? j / 2 : bracketSize - 1 - (j - 1) / 2;
  });
  return out;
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

  const rankSlots = seedRankSlots(bracketSize)
  for (let i = 0; i < seeded.length && i < bracketSize; i++) {
    slots[rankSlots[i]] = seeded[i].id
  }

  // Sem cabeça, cada inscrito sem cabeça ocupa a vaga de melhor cabeça que ainda estiver livre.
  let ui = 0
  for (let r = 0; r < bracketSize && ui < unseeded.length; r++) {
    if (slots[rankSlots[r]] === null) { slots[rankSlots[r]] = unseeded[ui].id; ui++ }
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

/** Rótulo da disputa de 3º lugar (partida com `stage: 'third_place'`, na rodada da final). */
export const THIRD_PLACE_LABEL = 'Disputa de 3º lugar'

/**
 * Padrão BWF: chave de 4 a 8 inscritos tem disputa de 3º lugar; de 9 em diante os dois semifinalistas derrotados
 * ficam empatados em 3º. Menos de 4 não tem semifinal completa.
 */
export function hasThirdPlaceMatch(entryCount: number): boolean {
  return entryCount >= 4 && entryCount <= 8
}

export function buildMatchDefs(drawId: string, slots: (string | null)[], options: { thirdPlace?: boolean } = {}): MatchDef[] {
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

  // Disputa de 3º lugar: joga na rodada da final entre os perdedores das duas semifinais. Entra depois da
  // propagação dos byes, para não interferir nela. Só com semifinais reais (chave de 4 vagas ou mais).
  if (options.thirdPlace && numRounds >= 2) {
    const bronze: MatchDef = {
      id: randomUUID(), drawId, round: 1, position: 2, registration1Id: null, registration2Id: null, nextMatchId: null,
      status: 'pending', roundLabel: THIRD_PLACE_LABEL, stage: 'third_place',
    }
    for (const semi of matchDefs.filter((m) => m.round === 2)) {
      semi.loserNextMatchId = bronze.id
      semi.loserNextSlot = semi.position
    }
    matchDefs.push(bronze)
  }

  return matchDefs
}
