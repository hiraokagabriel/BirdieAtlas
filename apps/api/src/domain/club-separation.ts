// Sorteio: separa inscritos do mesmo clube (melhor esforço). Parte do sorteio já feito e troca só os que não são
// cabeça de chave nem vaga de outra categoria, escolhendo trocas que diminuem o custo (subida de encosta com
// platôs). Nunca recusa o sorteio: se não dá para separar todos, fica o menor custo achado.
// Ver ESPECIFICACAO_COMPLETA.md, "Sorteio".

/** Clubes atuais de cada inscrição (uma dupla tem até dois). Inscrição sem clube não conflita com ninguém. */
export type ClubMap = ReadonlyMap<string, ReadonlySet<string>>

export function sharesClub(clubs: ClubMap, a: string, b: string): boolean {
  const ca = clubs.get(a)
  const cb = clubs.get(b)
  if (!ca || !cb) return false
  for (const club of ca) if (cb.has(club)) return true
  return false
}

const ITERATIONS = 4000

/** Troca posições móveis ao acaso; guarda a melhor ordem vista (aceita empate, para sair de platôs). */
function climb<T extends string | null>(start: readonly T[], movable: ReadonlySet<string>, cost: (order: readonly T[]) => number, rng: () => number): T[] {
  let current = [...start]
  const positions = current.map((v, i) => (v !== null && movable.has(v) ? i : -1)).filter((i) => i >= 0)
  let currentCost = cost(current)
  let best = current
  let bestCost = currentCost
  if (positions.length < 2 || currentCost === 0) return best
  for (let n = 0; n < ITERATIONS && bestCost > 0; n++) {
    const i = positions[Math.floor(rng() * positions.length)]!
    const j = positions[Math.floor(rng() * positions.length)]!
    if (i === j) continue
    const next = [...current];
    [next[i], next[j]] = [next[j]!, next[i]!]
    const nextCost = cost(next)
    if (nextCost <= currentCost) {
      current = next
      currentCost = nextCost
      if (nextCost < bestCost) { best = next; bestCost = nextCost }
    }
  }
  return best
}

/**
 * Rodada em que as posições `i` e `j` se encontram (1 = primeira rodada). A chave pareia a posição `p` com a
 * `tamanho - 1 - p` (ver `buildMatchDefs`); as partidas da 1ª rodada se agrupam de duas em duas, e assim por diante.
 */
export function meetingRound(i: number, j: number, size: number): number {
  const a = Math.min(i, size - 1 - i)
  const b = Math.min(j, size - 1 - j)
  return a === b ? 1 : Math.floor(Math.log2(a ^ b)) + 2
}

/** Chave de eliminação: quanto mais cedo o mesmo clube se encontra, maior o custo. `movable`: quem pode trocar de lugar. */
export function separateSlots(slots: readonly (string | null)[], movable: ReadonlySet<string>, clubs: ClubMap, rng: () => number = Math.random): (string | null)[] {
  const rounds = Math.max(1, Math.ceil(Math.log2(slots.length)))
  const cost = (order: readonly (string | null)[]) => {
    let total = 0
    for (let i = 0; i < order.length; i++) {
      const a = order[i]
      if (!a) continue
      for (let j = i + 1; j < order.length; j++) {
        const b = order[j]
        if (b && sharesClub(clubs, a, b)) total += 2 ** (rounds - meetingRound(i, j, order.length))
      }
    }
    return total
  }
  return climb(slots, movable, cost, rng)
}

/** Grupos: custo = pares do mesmo clube no mesmo grupo. Os tamanhos dos grupos não mudam. */
export function separateGroups(groups: readonly (readonly string[])[], movable: ReadonlySet<string>, clubs: ClubMap, rng: () => number = Math.random): string[][] {
  const sizes = groups.map((g) => g.length)
  const flat = groups.flat()
  const split = (order: readonly string[]) => { let at = 0; return sizes.map((s) => order.slice(at, (at += s))) }
  const cost = (order: readonly string[]) => {
    let total = 0
    for (const g of split(order)) for (let i = 0; i < g.length; i++) for (let j = i + 1; j < g.length; j++) if (sharesClub(clubs, g[i]!, g[j]!)) total++
    return total
  }
  return split(climb(flat, movable, cost, rng))
}

/** 1ª rodada do suíço: custo = confrontos do mesmo clube. O bye acompanha quem for trocado. */
export function separatePairs<R extends { pairs: readonly (readonly [string, string])[]; bye: string | null }>(
  round: R,
  movable: ReadonlySet<string>,
  clubs: ClubMap,
  rng: () => number = Math.random,
): R & { pairs: [string, string][] } {
  const flat = [...round.pairs.flat(), ...(round.bye ? [round.bye] : [])]
  const cost = (order: readonly string[]) => {
    let total = 0
    for (let i = 0; i + 1 < round.pairs.length * 2; i += 2) if (sharesClub(clubs, order[i]!, order[i + 1]!)) total++
    return total
  }
  const out = climb(flat, movable, cost, rng)
  const pairs: [string, string][] = round.pairs.map((_, i) => [out[2 * i]!, out[2 * i + 1]!])
  return { ...round, pairs, bye: round.bye ? out[out.length - 1]! : null }
}
