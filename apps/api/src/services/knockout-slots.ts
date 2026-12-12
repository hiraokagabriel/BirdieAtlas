import { and, eq, inArray } from 'drizzle-orm'
import type { TiebreakRule } from '@birdie-atlas/validators'
import { draws, matches, matchResults, tournamentCategories } from '../db/schema.js'
import { computeGroupStandings, isPending } from '../domain/groups.js'
import type { Executor } from './match-result.js'

// Vagas da eliminatória que vêm de um grupo (slot1Source / slot2Source). Quando o grupo termina, o
// classificado de cada colocação entra no lado vazio. Roda dentro da transação que gravou o resultado.

/** Critério de desempate da categoria da chave (`drawConfig.tiebreak`; padrão: saldo de sets). */
export async function drawTiebreak(ex: Executor, drawId: string): Promise<TiebreakRule> {
  const [row] = await ex.select({ config: tournamentCategories.drawConfig }).from(draws)
    .innerJoin(tournamentCategories, eq(tournamentCategories.id, draws.categoryId))
    .where(eq(draws.id, drawId))
  return row?.config?.tiebreak ?? 'bwf'
}

/** Preenche as vagas de `groupKey` na eliminatória. Devolve as partidas alteradas (vazio se o grupo não terminou). */
export async function fillGroupSlots(ex: Executor, drawId: string, groupKey: string): Promise<string[]> {
  const groupMatches = await ex.select().from(matches)
    .where(and(eq(matches.drawId, drawId), eq(matches.stage, 'group'), eq(matches.groupKey, groupKey)))
  if (groupMatches.length === 0 || groupMatches.some(isPending)) return []

  const setRows = await ex.select().from(matchResults).where(inArray(matchResults.matchId, groupMatches.map((m) => m.id)))
  const setsByMatchId = new Map<string, { score1: number; score2: number }[]>()
  for (const s of setRows) setsByMatchId.set(s.matchId, [...(setsByMatchId.get(s.matchId) ?? []), s])
  const [standings] = computeGroupStandings(groupMatches, setsByMatchId, await drawTiebreak(ex, drawId))
  if (!standings) return []

  const knockout = await ex.select().from(matches).where(and(eq(matches.drawId, drawId), eq(matches.stage, 'knockout')))
  const filled: string[] = []
  for (const m of knockout) {
    const side1 = m.slot1Source?.groupKey === groupKey && m.registration1Id === null
      ? standings.rows[m.slot1Source.rank - 1]?.registrationId
      : undefined
    const side2 = m.slot2Source?.groupKey === groupKey && m.registration2Id === null
      ? standings.rows[m.slot2Source.rank - 1]?.registrationId
      : undefined
    if (side1 === undefined && side2 === undefined) continue
    await ex.update(matches)
      .set({
        ...(side1 !== undefined ? { registration1Id: side1 } : {}),
        ...(side2 !== undefined ? { registration2Id: side2 } : {}),
        updatedAt: new Date(),
      })
      .where(eq(matches.id, m.id))
    filled.push(m.id)
  }
  return filled
}

/** Vaga já preenchida da eliminatória cujo classificado mudaria se o grupo ficasse como em `override`. */
export interface GroupReseedChange { matchId: string; registrationId: string }

/**
 * Vagas da eliminatória que hoje têm um classificado diferente do que a classificação do grupo daria, com o resultado
 * de `override` já aplicado (grupo ainda incompleto: toda vaga preenchida mudaria). Lê o estado atual; não grava.
 */
export async function planGroupReseed(
  ex: Executor, drawId: string, groupKey: string,
  override: { matchId: string; status: string; sets: { score1: number; score2: number }[] },
): Promise<GroupReseedChange[]> {
  const groupMatches = (await ex.select().from(matches)
    .where(and(eq(matches.drawId, drawId), eq(matches.stage, 'group'), eq(matches.groupKey, groupKey))))
    .map((m) => (m.id === override.matchId ? { ...m, status: override.status as typeof m.status } : m))
  const setRows = groupMatches.length ? await ex.select().from(matchResults).where(inArray(matchResults.matchId, groupMatches.map((m) => m.id))) : []
  const setsByMatchId = new Map<string, { score1: number; score2: number }[]>()
  for (const s of setRows) if (s.matchId !== override.matchId) setsByMatchId.set(s.matchId, [...(setsByMatchId.get(s.matchId) ?? []), s])
  setsByMatchId.set(override.matchId, override.sets)
  const complete = groupMatches.length > 0 && !groupMatches.some(isPending)
  const rows = complete ? computeGroupStandings(groupMatches, setsByMatchId, await drawTiebreak(ex, drawId))[0]?.rows ?? [] : []

  const knockout = await ex.select().from(matches).where(and(eq(matches.drawId, drawId), eq(matches.stage, 'knockout')))
  const changes: GroupReseedChange[] = []
  for (const m of knockout) {
    for (const [source, current] of [[m.slot1Source, m.registration1Id], [m.slot2Source, m.registration2Id]] as const) {
      if (source?.groupKey !== groupKey || current === null) continue
      if (rows[source.rank - 1]?.registrationId !== current) changes.push({ matchId: m.id, registrationId: current })
    }
  }
  return changes
}

/**
 * Vagas da eliminatória cujo classificado mudaria se o critério de desempate fosse `tiebreak`, com os resultados de
 * hoje. Só olha grupos já terminados (os outros não preencheram vaga). `groupKeys` são os grupos terminados. Não grava.
 */
export async function planTiebreakReseed(
  ex: Executor, drawId: string, tiebreak: TiebreakRule,
): Promise<{ changes: (GroupReseedChange & { status: string })[]; groupKeys: string[] }> {
  const groupMatches = await ex.select().from(matches).where(and(eq(matches.drawId, drawId), eq(matches.stage, 'group')))
  const setRows = groupMatches.length ? await ex.select().from(matchResults).where(inArray(matchResults.matchId, groupMatches.map((m) => m.id))) : []
  const setsByMatchId = new Map<string, { score1: number; score2: number }[]>()
  for (const s of setRows) setsByMatchId.set(s.matchId, [...(setsByMatchId.get(s.matchId) ?? []), s])
  const unfinished = new Set(groupMatches.filter(isPending).map((m) => m.groupKey))
  const standings = computeGroupStandings(groupMatches, setsByMatchId, tiebreak).filter((g) => !unfinished.has(g.key))
  const rowsByGroup = new Map(standings.map((g) => [g.key, g.rows]))

  const knockout = await ex.select().from(matches).where(and(eq(matches.drawId, drawId), eq(matches.stage, 'knockout')))
  const changes: (GroupReseedChange & { status: string })[] = []
  for (const m of knockout) {
    for (const [source, current] of [[m.slot1Source, m.registration1Id], [m.slot2Source, m.registration2Id]] as const) {
      const rows = source ? rowsByGroup.get(source.groupKey) : undefined
      if (!source || !rows || current === null) continue
      if (rows[source.rank - 1]?.registrationId !== current) changes.push({ matchId: m.id, registrationId: current, status: m.status })
    }
  }
  return { changes, groupKeys: standings.map((g) => g.key) }
}
