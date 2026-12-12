import { and, between, eq, inArray, isNull, sql } from 'drizzle-orm'
import { randomUUID } from 'crypto'
import { db } from '../db/index.js'
import { selectRegistrations } from '../db/registrations.js'
import {
  athletes, draws, matches, matchResults, pointRules, rankingEntries, rankings, rankingTournaments,
  tournamentCategories, tournamentRegistrations, tournaments,
} from '../db/schema.js'
import { isDoublesDiscipline, isGenderCompatible, normalizePair } from '../domain/eligibility.js'
import { computeDrawPlacements } from '../domain/placements.js'
import { findRule, resolvePoints } from '../domain/points.js'
import { sortRankingEntries } from '../domain/ranking-order.js'
import { isDrawFinished } from '../domain/groups.js'
import { personKey, pickCanonicalAthlete, type CanonicalCandidate } from '../domain/ranking-identity.js'
import { acceptedChildTenantIds, acceptedParentTenantIds } from './tenant-links.js'

// ---------------------------------------------------------------------------
// Motor único de ranking. Toda pontuação sai de `point_rules`; distribuir pontos de um
// torneio, reabri-lo e recalcular um ranking passam por `recalculateRanking`.
// ---------------------------------------------------------------------------

const FINAL_MATCH_STATUSES = ['completed', 'walkover', 'retired']

function isByeMatch(match: { registration1Id: string | null; registration2Id: string | null }): boolean {
  return match.registration1Id === null || match.registration2Id === null
}

/** Partida ainda sem desfecho: não terminou e não é bye. */
export function isPendingMatch(match: { status: string; registration1Id: string | null; registration2Id: string | null }): boolean {
  return !FINAL_MATCH_STATUSES.includes(match.status) && !isByeMatch(match)
}

// ---------------------------------------------------------------------------
// Acumulador por atleta com histórico por torneio (para countBestResults)
// ---------------------------------------------------------------------------
type TournamentResult = { tournamentId: string; points: number; placement: number }
// A pessoa (ou dupla) é identificada pelo código público: a mesma pessoa em perfis filhos soma (Fase C2).
type AthleteAcc = {
  codes: number[]
  resultsByTournament: Map<string, TournamentResult>
}

// ---------------------------------------------------------------------------
// Recálculo
// ---------------------------------------------------------------------------
// Um recálculo por ranking de cada vez, leitura e gravação: dois em paralelo (ex.: cascatas de dois filhos) poderiam
// gravar uma foto velha por cima de uma nova. shortcut: fila em memória, uma instância; com várias, lock no banco.
const recalcQueue = new Map<string, Promise<unknown>>()

export function recalculateRanking(rankingId: string): Promise<{ recalculated: number }> {
  const previous = recalcQueue.get(rankingId) ?? Promise.resolve()
  const next = previous.catch(() => undefined).then(() => recalculateRankingNow(rankingId))
  recalcQueue.set(rankingId, next)
  void next.finally(() => { if (recalcQueue.get(rankingId) === next) recalcQueue.delete(rankingId) }).catch(() => undefined)
  return next
}

async function recalculateRankingNow(rankingId: string) {
  const [ranking] = await db.select().from(rankings).where(eq(rankings.id, rankingId))
  if (!ranking) throw new Error('Ranking not found')

  let tournamentLinks: { tournamentId: string; tournamentMultiplier: number; levelOverride: string | null; isScoring: boolean }[] = []

  if (ranking.autoInclude) {
    const allT = await db.select().from(tournaments)
      .where(and(
        eq(tournaments.tenantId, ranking.tenantId), eq(tournaments.pointsAwarded, true), eq(tournaments.kind, 'official'), isNull(tournaments.deletedAt),
        // Ranking é anual: só torneios que começam no ano dele.
        between(tournaments.startDate, `${ranking.year}-01-01`, `${ranking.year}-12-31`),
      ))
    tournamentLinks = allT.map((t) => ({ tournamentId: t.id, tournamentMultiplier: 1.0, levelOverride: null, isScoring: true }))
  } else {
    const links = await db.select().from(rankingTournaments)
      .where(and(eq(rankingTournaments.rankingId, rankingId), eq(rankingTournaments.isScoring, true)))
    tournamentLinks = links.map((l) => ({
      tournamentId: l.tournamentId,
      tournamentMultiplier: l.tournamentMultiplier,
      levelOverride: l.levelOverride ?? null,
      isScoring: l.isScoring,
    }))
  }

  const rules = await db.select().from(pointRules)
    .where(and(eq(pointRules.rankingId, rankingId), isNull(pointRules.deletedAt)))

  // Perfis filhos com vínculo aceito: seus torneios oficiais encerrados do ano, de nível com regra, entram com peso 1.
  const childIds = await acceptedChildTenantIds(ranking.tenantId)
  // Torneio de filho só conta pelos critérios da Fase C2, nunca por vínculo manual (ranking_tournaments).
  const eligibleChild = new Set<string>()
  if (childIds.length) {
    const childTournaments = await db.select().from(tournaments).where(and(
      inArray(tournaments.tenantId, childIds),
      eq(tournaments.kind, 'official'),
      eq(tournaments.status, 'completed'),
      isNull(tournaments.deletedAt),
      between(tournaments.startDate, `${ranking.year}-01-01`, `${ranking.year}-12-31`),
    ))
    const linked = new Set(tournamentLinks.map((l) => l.tournamentId))
    for (const t of childTournaments) {
      if (!findRule(rules, t.level, ranking.discipline)) continue
      eligibleChild.add(t.id)
      if (linked.has(t.id)) continue
      tournamentLinks.push({ tournamentId: t.id, tournamentMultiplier: 1.0, levelOverride: null, isScoring: true })
    }
  }
  const tenantIds = [ranking.tenantId, ...childIds]

  const isDoubles = isDoublesDiscipline(ranking.discipline)
  const acc = new Map<string, AthleteAcc>()
  // Linhas de atleta vistas por código, para escolher o atleta canônico de cada pessoa.
  const seenByCode = new Map<number, Map<string, CanonicalCandidate>>()
  const see = (a: CanonicalCandidate & { publicCode: number }) => {
    const rows = seenByCode.get(a.publicCode) ?? new Map<string, CanonicalCandidate>()
    rows.set(a.id, a)
    seenByCode.set(a.publicCode, rows)
  }

  for (const link of tournamentLinks) {
    const { tournamentId, tournamentMultiplier, levelOverride } = link

    const [tournament] = await db.select().from(tournaments).where(and(eq(tournaments.id, tournamentId), inArray(tournaments.tenantId, tenantIds)))
    if (!tournament || tournament.kind === 'friendly') continue
    if (tournament.tenantId !== ranking.tenantId && !eligibleChild.has(tournament.id)) continue

    const effectiveLevel = levelOverride ?? tournament.level

    const categories = await db.select().from(tournamentCategories)
      .where(and(
        eq(tournamentCategories.tournamentId, tournamentId),
        eq(tournamentCategories.discipline, ranking.discipline),
      ))

    for (const category of categories) {
      const drawList = await db.select().from(draws).where(eq(draws.categoryId, category.id))
      if (!drawList.length) continue

      const allMatches = await db.select().from(matches).where(eq(matches.drawId, drawList[0]!.id))

      if (allMatches.some(isPendingMatch) || !isDrawFinished(category.drawType, allMatches, drawList[0]!.config)) continue

      const setsByMatchId = new Map<string, { score1: number; score2: number }[]>()
      for (const match of allMatches) {
        if (match.registration1Id === null && match.registration2Id === null) continue
        setsByMatchId.set(match.id, await db.select().from(matchResults).where(eq(matchResults.matchId, match.id)))
      }
      const placementByReg = computeDrawPlacements(category.drawType, allMatches, setsByMatchId, category.drawConfig?.tiebreak)

      const regIds = [...placementByReg.keys()]
      if (!regIds.length) continue

      const regs = await selectRegistrations(inArray(tournamentRegistrations.id, regIds), { includeDeleted: true })
      const allAthleteIds = [...new Set(regs.flatMap((r) => [r.athleteId, r.athlete2Id].filter(Boolean) as string[]))]
      const athleteRows = allAthleteIds.length
        ? await db.select().from(athletes).where(and(inArray(athletes.id, allAthleteIds), inArray(athletes.tenantId, tenantIds)))
        : []
      const athleteMap = new Map(athleteRows.map((a) => [a.id, a]))

      for (const [regId, placement] of placementByReg.entries()) {
        const reg = regs.find((r) => r.id === regId)
        if (!reg) continue
        const a1 = athleteMap.get(reg.athleteId)
        const a2 = reg.athlete2Id ? athleteMap.get(reg.athlete2Id) : undefined
        if (!a1) continue
        if (!isGenderCompatible(ranking.discipline, a1.gender, a2?.gender)) continue

        // Padrão BWF: os dois semifinalistas derrotados pontuam como 3º, mesmo com disputa de 3º lugar (que só desempata a medalha).
        const pointsPlacement = placement === 4 && (category.drawType === 'single_elimination' || category.drawType === 'group_then_elimination') ? 3 : placement
        const pts = Math.round(resolvePoints(rules, effectiveLevel, ranking.discipline, pointsPlacement) * tournamentMultiplier)

        if (isDoubles && !a2) continue
        const codes = isDoubles ? [a1.publicCode, a2!.publicCode] : [a1.publicCode]
        const key = personKey(codes)
        if (!acc.has(key)) acc.set(key, { codes, resultsByTournament: new Map() })
        const entry = acc.get(key)!
        see(a1)
        if (isDoubles) see(a2!)
        const prev = entry.resultsByTournament.get(tournamentId)
        if (!prev || pts > prev.points) {
          entry.resultsByTournament.set(tournamentId, { tournamentId, points: pts, placement })
        }
      }
    }
  }

  const final: {
    athleteId: string; athlete2Id: string | null; totalPoints: number; tournamentsCount: number
    resultsDetail: TournamentResult[]; counted: TournamentResult[]
  }[] = []

  // Atleta canônico por código: entram também as linhas do perfil do ranking (a cópia do pai vence).
  const allCodes = [...seenByCode.keys()]
  if (allCodes.length) {
    const own = await db.select().from(athletes)
      .where(and(eq(athletes.tenantId, ranking.tenantId), inArray(athletes.publicCode, allCodes)))
    for (const a of own) see(a)
  }
  const canonical = (code: number) => pickCanonicalAthlete([...(seenByCode.get(code)?.values() ?? [])], ranking.tenantId)!

  for (const entry of acc.values()) {
    const [c1, c2] = entry.codes
    const [athleteId, athlete2Id] = c2 === undefined
      ? [canonical(c1!), null]
      : normalizePair(canonical(c1!), canonical(c2))
    const allResults = [...entry.resultsByTournament.values()]
    const tournamentsCount = allResults.length

    if (ranking.minTournamentsRequired > 0 && tournamentsCount < ranking.minTournamentsRequired) continue

    const resultsToCount = ranking.countBestResults
      ? [...allResults].sort((a, b) => b.points - a.points).slice(0, ranking.countBestResults)
      : allResults

    final.push({
      athleteId,
      athlete2Id,
      totalPoints: resultsToCount.reduce((sum, r) => sum + r.points, 0),
      tournamentsCount,
      resultsDetail: [...allResults].sort((a, b) => b.points - a.points),
      counted: resultsToCount,
    })
  }

  // Desempate: ver domain/ranking-order.ts.
  const sorted = sortRankingEntries(final)

  // Grava de uma vez, sob lock do ranking: dois recálculos simultâneos (ex.: em cascata dos filhos) não duplicam.
  await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`ranking:${rankingId}`}))`)
    await tx.delete(rankingEntries).where(eq(rankingEntries.rankingId, rankingId))
    if (sorted.length) {
      await tx.insert(rankingEntries).values(
      sorted.map((e, i) => ({
        id: randomUUID(),
        rankingId,
        athleteId: e.athleteId,
        athlete2Id: e.athlete2Id,
        totalPoints: e.totalPoints,
        tournamentsCount: e.tournamentsCount,
        resultsDetail: e.resultsDetail,
        position: i + 1,
      }))
      )
    }
    await tx.update(rankings)
      .set({ lastCalculatedAt: new Date(), updatedAt: new Date() })
      .where(eq(rankings.id, rankingId))
  })

  return { recalculated: sorted.length }
}

// ---------------------------------------------------------------------------
// Distribuir e revogar os pontos de um torneio
// ---------------------------------------------------------------------------
type TournamentRow = typeof tournaments.$inferSelect

export interface AwardedEntry {
  rankingId: string
  rankingName: string
  athleteId: string
  athlete2Id: string | null
  placement: number
  points: number
}

export type AwardResult =
  | {
      ok: true
      awarded: AwardedEntry[]
      rankings: { id: string; name: string; recalculated: number }[]
      skipped: { rankingName: string; reason: string }[]
    }
  | {
      ok: false
      code: 'TOURNAMENT_NOT_FINISHED' | 'NO_RANKING' | 'NO_POINT_RULES' | 'FRIENDLY_TOURNAMENT'
      message: string
      details?: unknown
    }

/**
 * Distribui os pontos de um torneio: vincula o torneio aos rankings ativos do tenant que têm
 * categoria na disciplina e regra para o nível, marca `pointsAwarded` e recalcula esses rankings.
 * Só vale quando todas as categorias têm chave e todas as partidas terminaram.
 */
export async function awardTournamentPoints(tournament: TournamentRow): Promise<AwardResult> {
  if (tournament.kind === 'friendly') {
    return { ok: false, code: 'FRIENDLY_TOURNAMENT', message: 'Torneio amistoso não pontua. Torne-o oficial em Configurações para distribuir pontos.' }
  }
  const categories = await db.select().from(tournamentCategories)
    .where(and(eq(tournamentCategories.tournamentId, tournament.id), isNull(tournamentCategories.deletedAt)))

  const unfinished: string[] = []
  for (const category of categories) {
    const [draw] = await db.select().from(draws).where(eq(draws.categoryId, category.id))
    if (!draw) { unfinished.push(`${category.name}: chave não gerada`); continue }
    const drawMatches = await db.select().from(matches).where(eq(matches.drawId, draw.id))
    const pending = drawMatches.filter(isPendingMatch).length
    if (!drawMatches.length) unfinished.push(`${category.name}: chave vazia`)
    else if (pending > 0) unfinished.push(`${category.name}: ${pending} partida(s) pendente(s)`)
    else if (!isDrawFinished(category.drawType, drawMatches, draw.config)) {
      unfinished.push(`${category.name}: ${category.drawType === 'swiss' ? 'faltam rodadas do suíço' : category.drawType === 'double_elimination' ? 'a grande final ainda não foi jogada' : 'eliminatória ainda não gerada'}`)
    }
  }
  if (!categories.length || unfinished.length) {
    return {
      ok: false,
      code: 'TOURNAMENT_NOT_FINISHED',
      message: 'Só é possível distribuir pontos quando todas as categorias têm chave e todas as partidas terminaram.',
      details: { unfinished },
    }
  }

  const disciplines = new Set<string>(categories.map((c) => c.discipline))
  const candidates = (await db.select().from(rankings).where(and(
    eq(rankings.tenantId, tournament.tenantId),
    eq(rankings.status, 'active'),
    isNull(rankings.deletedAt),
  ))).filter((r) => disciplines.has(r.discipline))
  if (!candidates.length) {
    return { ok: false, code: 'NO_RANKING', message: 'Nenhum ranking ativo cobre as disciplinas deste torneio.' }
  }

  const applicable: typeof candidates = []
  const skipped: { rankingName: string; reason: string }[] = []
  for (const ranking of candidates) {
    const rules = await db.select().from(pointRules)
      .where(and(eq(pointRules.rankingId, ranking.id), isNull(pointRules.deletedAt)))
    if (findRule(rules, tournament.level, ranking.discipline)) applicable.push(ranking)
    else skipped.push({ rankingName: ranking.name, reason: `Sem regra de pontos para o nível ${tournament.level}.` })
  }
  if (!applicable.length) {
    return {
      ok: false,
      code: 'NO_POINT_RULES',
      message: `Nenhum ranking tem regra de pontos para o nível ${tournament.level}. Configure em Rankings, aba Regras de pontos.`,
      details: { skipped },
    }
  }

  const createdLinkIds: string[] = []
  try {
    await db.update(tournaments).set({ pointsAwarded: true, updatedAt: new Date() }).where(eq(tournaments.id, tournament.id))

    for (const ranking of applicable) {
      const [existing] = await db.select({ id: rankingTournaments.id }).from(rankingTournaments)
        .where(and(eq(rankingTournaments.rankingId, ranking.id), eq(rankingTournaments.tournamentId, tournament.id)))
      if (existing) continue
      const [link] = await db.insert(rankingTournaments)
        .values({ id: randomUUID(), rankingId: ranking.id, tournamentId: tournament.id, isScoring: true })
        .returning({ id: rankingTournaments.id })
      createdLinkIds.push(link!.id)
    }

    const recalculated: { id: string; name: string; recalculated: number }[] = []
    const awarded: AwardedEntry[] = []
    for (const ranking of applicable) {
      const { recalculated: count } = await recalculateRanking(ranking.id)
      recalculated.push({ id: ranking.id, name: ranking.name, recalculated: count })

      const entries = await db.select().from(rankingEntries).where(eq(rankingEntries.rankingId, ranking.id))
      for (const entry of entries) {
        const results = Array.isArray(entry.resultsDetail) ? (entry.resultsDetail as TournamentResult[]) : []
        const result = results.find((r) => r.tournamentId === tournament.id)
        if (result) {
          awarded.push({
            rankingId: ranking.id,
            rankingName: ranking.name,
            athleteId: entry.athleteId,
            athlete2Id: entry.athlete2Id,
            placement: result.placement,
            points: result.points,
          })
        }
      }
    }
    return { ok: true, awarded, rankings: recalculated, skipped }
  } catch (error) {
    // Falhou no meio: devolve o torneio ao estado anterior para poder tentar de novo
    await db.update(tournaments).set({ pointsAwarded: false, updatedAt: new Date() }).where(eq(tournaments.id, tournament.id))
    if (createdLinkIds.length) await db.delete(rankingTournaments).where(inArray(rankingTournaments.id, createdLinkIds))
    throw error
  }
}

/**
 * Tira os pontos de um torneio dos rankings: desfaz os vínculos e recalcula todo ranking que o contava
 * (por vínculo ou por `autoInclude`). Chame depois de `pointsAwarded` já ter voltado a `false`.
 */
export async function revokeTournamentPoints(tournament: TournamentRow): Promise<number> {
  const links = await db.select({ rankingId: rankingTournaments.rankingId }).from(rankingTournaments)
    .where(eq(rankingTournaments.tournamentId, tournament.id))
  const autoRankings = await db.select({ id: rankings.id }).from(rankings).where(and(
    eq(rankings.tenantId, tournament.tenantId),
    eq(rankings.autoInclude, true),
    isNull(rankings.deletedAt),
  ))
  const affected = [...new Set([...links.map((l) => l.rankingId), ...autoRankings.map((r) => r.id)])]

  if (links.length) await db.delete(rankingTournaments).where(eq(rankingTournaments.tournamentId, tournament.id))
  for (const rankingId of affected) await recalculateRanking(rankingId)
  return affected.length
}

// ---------------------------------------------------------------------------
// Recálculo em cascata entre perfis (Fase C2)
// ---------------------------------------------------------------------------

/** Recalcula todos os rankings ativos de um perfil (ex.: vínculo aceito ou revogado). */
export async function recalculateTenantRankings(tenantId: string): Promise<void> {
  const list = await db.select({ id: rankings.id }).from(rankings)
    .where(and(eq(rankings.tenantId, tenantId), eq(rankings.status, 'active'), isNull(rankings.deletedAt)))
  for (const r of list) await recalculateRanking(r.id)
}

/** Recalcula os rankings dos perfis pai aceitos de um perfil (torneio do filho encerrado, reaberto ou excluído). */
export async function recalculateParentRankings(childTenantId: string): Promise<void> {
  for (const parentId of await acceptedParentTenantIds(childTenantId)) await recalculateTenantRankings(parentId)
}
