import type { TiebreakRule } from '@birdie-atlas/validators'
import { computeRoundRobinPlacements } from './round-robin.js'
import { computeGroupKnockoutPlacements } from './groups.js'
import { computeSwissPlacements } from './swiss.js'
import { computeDoubleEliminationPlacements } from './double-elimination.js'

// Colocação final de uma chave, derivada das partidas. Regra única: o motor de ranking e o
// encerramento do torneio usam esta função.

export interface PlacementMatch {
  id: string
  /** A rodada de número mais alto é a primeira fase; a rodada 1 é a final. */
  round: number
  registration1Id: string | null
  registration2Id: string | null
  /** Grupos + eliminatória: só as partidas `knockout` entram na colocação da eliminatória. */
  stage?: string | null
}

export interface PlacementSet {
  score1: number
  score2: number
}

function winnerSlotFromSets(sets: PlacementSet[]): 1 | 2 | null {
  if (!sets.length) return null
  const w1 = sets.filter((s) => s.score1 > s.score2).length
  const w2 = sets.filter((s) => s.score2 > s.score1).length
  return w1 > w2 ? 1 : w2 > w1 ? 2 : null
}

/** Vencedor e perdedor de uma partida; null quando não dá para decidir. */
function resolveWinnerLoser(
  match: PlacementMatch,
  sets: PlacementSet[],
): { winnerRegId: string; loserRegId: string | null } | null {
  const { registration1Id, registration2Id } = match

  // Bye: um lado é null, o lado presente avança
  if (registration2Id === null && registration1Id !== null) return { winnerRegId: registration1Id, loserRegId: null }
  if (registration1Id === null && registration2Id !== null) return { winnerRegId: registration2Id, loserRegId: null }
  if (!registration1Id || !registration2Id) return null

  const slot = winnerSlotFromSets(sets)
  if (!slot) return null
  return {
    winnerRegId: slot === 1 ? registration1Id : registration2Id,
    loserRegId: slot === 1 ? registration2Id : registration1Id,
  }
}

/**
 * Colocação por inscrição: vencedor da final = 1º; perdedor da rodada `r` = 2º na final e
 * `2^(r-1) + 1` nas demais (3º nas semifinais, 5º nas quartas, 9º nas oitavas). Com disputa de 3º lugar
 * (`stage: 'third_place'`), o vencedor dela é 3º e o perdedor 4º.
 */
export function computePlacements(
  matches: PlacementMatch[],
  setsByMatchId: Map<string, PlacementSet[]>,
): Map<string, number> {
  // O chamador é responsável por só chamar com todas as partidas da chave encerradas.
  const placementByReg = new Map<string, number>()

  // A disputa de 3º lugar decide 3º e 4º e vale mais que o empate das semifinais: entra por último.
  const ordered = [...matches.filter((m) => m.stage !== 'third_place'), ...matches.filter((m) => m.stage === 'third_place')]
  for (const match of ordered) {
    if (match.registration1Id === null && match.registration2Id === null) continue

    const result = resolveWinnerLoser(match, setsByMatchId.get(match.id) ?? [])
    if (!result) continue

    const { winnerRegId, loserRegId } = result
    if (match.stage === 'third_place') {
      placementByReg.set(winnerRegId, 3)
      if (loserRegId) placementByReg.set(loserRegId, 4)
      continue
    }
    const loserPlacement = match.round === 1 ? 2 : Math.pow(2, match.round - 1) + 1
    if (loserRegId) placementByReg.set(loserRegId, loserPlacement)
    if (match.round === 1) placementByReg.set(winnerRegId, 1)
  }

  return placementByReg
}

/** Formatos de chave, na mesma ordem do enum `draw_type` (db/schema.ts). Fonte única para validação e colocação. */
export const DRAW_FORMATS = ['single_elimination', 'round_robin', 'group_then_elimination', 'swiss', 'double_elimination'] as const
export type DrawFormat = (typeof DRAW_FORMATS)[number]

/** Colocação conforme o formato da categoria. Eliminação: pela rodada de saída; todos contra todos: pela classificação. */
export function computeDrawPlacements(
  format: DrawFormat,
  matches: PlacementMatch[],
  setsByMatchId: Map<string, PlacementSet[]>,
  tiebreak: TiebreakRule = 'bwf',
): Map<string, number> {
  if (format === 'round_robin') return computeRoundRobinPlacements(matches, setsByMatchId, tiebreak)
  if (format === 'group_then_elimination') return computeGroupKnockoutPlacements(matches, setsByMatchId)
  if (format === 'double_elimination') return computeDoubleEliminationPlacements(matches, setsByMatchId)
  if (format === 'swiss') return computeSwissPlacements(matches, setsByMatchId)
  return computePlacements(matches, setsByMatchId)
}
