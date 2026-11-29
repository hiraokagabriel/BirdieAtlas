import { randomInt as cryptoRandomInt } from 'node:crypto'
import { ATHLETE_CODE_MAX, ATHLETE_CODE_MIN } from '@birdie-atlas/validators'

// Código público do atleta (ver especificação, Tenant). O banco garante a unicidade; aqui só o sorteio.
type RandomInt = (min: number, max: number) => number

export function generateAthleteCode(randomInt: RandomInt = cryptoRandomInt): number {
  return randomInt(ATHLETE_CODE_MIN, ATHLETE_CODE_MAX + 1)
}

/** `count` códigos distintos, na ordem sorteada. */
export function candidateCodes(count: number, randomInt: RandomInt = cryptoRandomInt): number[] {
  const codes = new Set<number>()
  while (codes.size < count) codes.add(generateAthleteCode(randomInt))
  return [...codes]
}

/** Candidatos fora de `taken`, na ordem, até `count`. */
export function pickFreeCodes(candidates: number[], taken: ReadonlySet<number>, count: number): number[] {
  return candidates.filter((code) => !taken.has(code)).slice(0, count)
}
