import type { FastifyInstance } from 'fastify'
import { db } from '../db/index.js'
import {
  athletes, clubs, athleteAffiliations,
  tournaments, tournamentCategories, draws, matches, matchResults,
  tournamentRegistrations,
} from '../db/schema.js'
import { eq, inArray, or, and, isNull, count, countDistinct, asc } from 'drizzle-orm'
import { buildAttentionItems } from '../domain/attention.js'
import { selectRegistrations } from '../db/registrations.js'
import { requestTenantId } from '../middleware/tenant-scope.js'

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
function activeTournamentsOf(tenantId: string) {
  return db.select().from(tournaments)
    .where(and(eq(tournaments.tenantId, tenantId), eq(tournaments.status, 'in_progress'), eq(tournaments.hidden, false), isNull(tournaments.deletedAt)))
}

function athleteDisplayName(a: { name: string } | null): string {
  return a?.name ?? '?'
}

function pairName(a1: { name: string } | null, a2: { name: string } | null): string {
  if (a2) return `${athleteDisplayName(a1)} / ${athleteDisplayName(a2)}`
  return athleteDisplayName(a1)
}

function roundLabel(round: number): string {
  if (round === 1) return 'Final'
  if (round === 2) return 'Semifinal'
  if (round === 3) return 'Quartas'
  return `Rodada ${round}`
}

function getWinnerSlot(sets: { score1: number; score2: number }[]): 1 | 2 | null {
  const w1 = sets.filter((s) => s.score1 > s.score2).length
  const w2 = sets.filter((s) => s.score2 > s.score1).length
  return w1 > w2 ? 1 : w2 > w1 ? 2 : null
}

function scoreString(sets: { setNumber: number; score1: number; score2: number }[]): string {
  return sets
    .sort((a, b) => a.setNumber - b.setNumber)
    .map((s) => `${s.score1}-${s.score2}`)
    .join(', ')
}

// ---------------------------------------------------------------------------
// Resolve registration -> athlete names
// ---------------------------------------------------------------------------
async function buildRegAthleteMap(regIds: string[]) {
  if (!regIds.length) return new Map<string, { a1Name: string; a2Name: string | null }>()

  const regs = await selectRegistrations(inArray(tournamentRegistrations.id, regIds), { includeDeleted: true })

  const athleteIds = [...new Set(regs.flatMap((r) => [r.athleteId, r.athlete2Id].filter(Boolean) as string[]))]
  const athleteRows = athleteIds.length
    ? await db.select().from(athletes).where(inArray(athletes.id, athleteIds))
    : []
  const athleteMap = new Map(athleteRows.map((a) => [a.id, a]))

  const result = new Map<string, { a1Name: string; a2Name: string | null }>()
  for (const r of regs) {
    const a1 = athleteMap.get(r.athleteId) ?? null
    const a2 = r.athlete2Id ? (athleteMap.get(r.athlete2Id) ?? null) : null
    result.set(r.id, { a1Name: athleteDisplayName(a1), a2Name: a2?.name ?? null })
  }
  return result
}

// ---------------------------------------------------------------------------
// Routes
// ---------------------------------------------------------------------------
export async function dashboardRoutes(app: FastifyInstance) {

  // -------------------------------------------------------------------------
  // GET /dashboard/stats
  // -------------------------------------------------------------------------
  app.get('/dashboard/stats', async (request) => {
    const tenantId = requestTenantId(request)
    const [[athleteCount], [clubCount], activeTournaments] = await Promise.all([
      // Atletas ativos com afiliação vigente no tenant
      db.select({ total: countDistinct(athleteAffiliations.athleteId) })
        .from(athleteAffiliations)
        .innerJoin(athletes, eq(athletes.id, athleteAffiliations.athleteId))
        .where(and(eq(athleteAffiliations.tenantId, tenantId), isNull(athleteAffiliations.endedAt), eq(athletes.active, true), isNull(athletes.deletedAt))),
      db.select({ total: count() }).from(clubs).where(and(eq(clubs.tenantId, tenantId), eq(clubs.active, true), isNull(clubs.deletedAt))),
      activeTournamentsOf(tenantId),
    ])

    const totalAthletes = athleteCount?.total ?? 0
    const totalClubs    = clubCount?.total ?? 0

    // Conta disciplinas únicas dentre torneios ativos (in_progress)
    const activeTournamentIds = activeTournaments.map((t) => t.id)

    let activeCategories = 0
    if (activeTournamentIds.length) {
      const cats = await db.select().from(tournamentCategories)
        .where(inArray(tournamentCategories.tournamentId, activeTournamentIds))
      const uniqueDisciplines = new Set(cats.map((c) => c.discipline))
      activeCategories = uniqueDisciplines.size
    }

    // Partidas disputadas e pendentes (em todos os torneios in_progress)
    let matchesPlayed  = 0
    let matchesPending = 0

    if (activeTournamentIds.length) {
      const cats = await db.select().from(tournamentCategories)
        .where(inArray(tournamentCategories.tournamentId, activeTournamentIds))
      const catIds = cats.map((c) => c.id)

      if (catIds.length) {
        const drawList = await db.select().from(draws)
          .where(inArray(draws.categoryId, catIds))
        const drawIds = drawList.map((d) => d.id)

        if (drawIds.length) {
          const allMatches = await db.select().from(matches)
            .where(inArray(matches.drawId, drawIds))
          matchesPlayed  = allMatches.filter((m) => ['completed', 'walkover', 'retired'].includes(m.status)).length
          matchesPending = allMatches.filter((m) => ['pending', 'in_progress'].includes(m.status)).length
        }
      }
    }

    return { totalAthletes, totalClubs, activeCategories, matchesPlayed, matchesPending }
  })

  // -------------------------------------------------------------------------
  // GET /dashboard/recent-matches
  // Returns last 10 completed matches across all in_progress tournaments
  // -------------------------------------------------------------------------
  app.get('/dashboard/recent-matches', async (request) => {
    const activeTournaments = await activeTournamentsOf(requestTenantId(request))

    if (!activeTournaments.length) return []

    const cats = await db.select().from(tournamentCategories)
      .where(inArray(tournamentCategories.tournamentId, activeTournaments.map((t) => t.id)))

    if (!cats.length) return []

    const drawList = await db.select().from(draws)
      .where(inArray(draws.categoryId, cats.map((c) => c.id)))

    if (!drawList.length) return []

    const allMatches = await db.select().from(matches)
      .where(inArray(matches.drawId, drawList.map((d) => d.id)))

    const completedMatches = allMatches
      .filter((m) => ['completed', 'walkover', 'retired'].includes(m.status) && (m.registration1Id || m.registration2Id))
      .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())
      .slice(0, 10)

    if (!completedMatches.length) return []

    // Draw -> category map
    const drawCatMap = new Map(drawList.map((d) => [d.id, cats.find((c) => c.id === d.categoryId)]))

    // Busca resultados e atletas
    const regIds = [...new Set(completedMatches.flatMap((m) => [m.registration1Id, m.registration2Id].filter(Boolean) as string[]))]
    const [regAthleteMap, allResults] = await Promise.all([
      buildRegAthleteMap(regIds),
      db.select().from(matchResults).where(inArray(matchResults.matchId, completedMatches.map((m) => m.id))),
    ])

    return completedMatches.map((match) => {
      const cat = drawCatMap.get(match.drawId)
      const sets = allResults.filter((r) => r.matchId === match.id)
      const winner = getWinnerSlot(sets)

      const reg1 = match.registration1Id ? regAthleteMap.get(match.registration1Id) : null
      const reg2 = match.registration2Id ? regAthleteMap.get(match.registration2Id) : null

      const name1 = reg1 ? pairName({ name: reg1.a1Name }, reg1.a2Name ? { name: reg1.a2Name } : null) : 'BYE'
      const name2 = reg2 ? pairName({ name: reg2.a1Name }, reg2.a2Name ? { name: reg2.a2Name } : null) : 'BYE'

      const winnerName = winner === 1 ? name1 : winner === 2 ? name2 : name1
      const loserName  = winner === 1 ? name2 : winner === 2 ? name1 : name2

      return {
        matchId:      match.id,
        categoryName: cat?.name ?? '—',
        discipline:   cat?.discipline ?? '—',
        round:        match.round,
        roundLabel:   match.roundLabel,
        winnerName,
        loserName,
        score:        scoreString(sets),
        completedAt:  match.updatedAt,
      }
    })
  })

  // -------------------------------------------------------------------------
  // GET /dashboard/upcoming-matches
  // Returns pending + in_progress matches across all in_progress tournaments
  // -------------------------------------------------------------------------
  app.get('/dashboard/upcoming-matches', async (request) => {
    const activeTournaments = await activeTournamentsOf(requestTenantId(request))

    if (!activeTournaments.length) return []

    const cats = await db.select().from(tournamentCategories)
      .where(inArray(tournamentCategories.tournamentId, activeTournaments.map((t) => t.id)))

    if (!cats.length) return []

    const drawList = await db.select().from(draws)
      .where(inArray(draws.categoryId, cats.map((c) => c.id)))

    if (!drawList.length) return []

    const allMatches = await db.select().from(matches)
      .where(inArray(matches.drawId, drawList.map((d) => d.id)))

    // Só partidas com ambos os participantes definidos
    const upcoming = allMatches
      .filter((m) =>
        ['pending', 'in_progress'].includes(m.status) &&
        m.registration1Id && m.registration2Id
      )
      .sort((a, b) => {
        // in_progress primeiro, depois por scheduledAt
        if (a.status === 'in_progress' && b.status !== 'in_progress') return -1
        if (b.status === 'in_progress' && a.status !== 'in_progress') return 1
        if (a.scheduledAt && b.scheduledAt) return new Date(a.scheduledAt).getTime() - new Date(b.scheduledAt).getTime()
        if (a.scheduledAt) return -1
        if (b.scheduledAt) return 1
        return a.round - b.round
      })
      .slice(0, 10)

    if (!upcoming.length) return []

    const drawCatMap = new Map(drawList.map((d) => [d.id, cats.find((c) => c.id === d.categoryId)]))

    const regIds = [...new Set(upcoming.flatMap((m) => [m.registration1Id, m.registration2Id].filter(Boolean) as string[]))]
    const regAthleteMap = await buildRegAthleteMap(regIds)

    return upcoming.map((match) => {
      const cat  = drawCatMap.get(match.drawId)
      const reg1 = match.registration1Id ? regAthleteMap.get(match.registration1Id) : null
      const reg2 = match.registration2Id ? regAthleteMap.get(match.registration2Id) : null

      const player1 = reg1 ? pairName({ name: reg1.a1Name }, reg1.a2Name ? { name: reg1.a2Name } : null) : 'BYE'
      const player2 = reg2 ? pairName({ name: reg2.a1Name }, reg2.a2Name ? { name: reg2.a2Name } : null) : 'BYE'

      return {
        matchId:      match.id,
        categoryName: cat?.name ?? '—',
        discipline:   cat?.discipline ?? '—',
        round:        match.round,
        roundLabel:   match.roundLabel,
        player1,
        player2,
        scheduledAt:  match.scheduledAt ?? null,
        courtNumber:  match.courtNumber ?? null,
        status:       match.status as 'pending' | 'in_progress',
      }
    })
  })

  // -------------------------------------------------------------------------
  // GET /dashboard/attention
  // "Precisa de você": inscrições a aprovar, categorias sem chave e chaves não publicadas nos torneios ativos,
  // e quantas partidas estão em quadra agora (contador do menu "Ao vivo"). Só contagens e nomes de torneio e
  // categoria: nada de dado pessoal.
  // -------------------------------------------------------------------------
  app.get('/dashboard/attention', async (request) => {
    const tenantId = requestTenantId(request)
    const active = await db.select({ id: tournaments.id, name: tournaments.name, status: tournaments.status })
      .from(tournaments)
      .where(and(
        eq(tournaments.tenantId, tenantId),
        inArray(tournaments.status, ['registration_open', 'registration_closed', 'in_progress']),
        isNull(tournaments.deletedAt),
      ))
      .orderBy(asc(tournaments.startDate), asc(tournaments.name))
    if (!active.length) return { liveMatches: 0, items: [] }

    const categories = await db.select({ id: tournamentCategories.id, tournamentId: tournamentCategories.tournamentId, name: tournamentCategories.name })
      .from(tournamentCategories)
      .where(and(inArray(tournamentCategories.tournamentId, active.map((t) => t.id)), isNull(tournamentCategories.deletedAt)))
      .orderBy(asc(tournamentCategories.name))
    const categoryIds = categories.map((c) => c.id)
    if (!categoryIds.length) return { liveMatches: 0, items: [] }

    const [registrationCounts, drawRows] = await Promise.all([
      db.select({ categoryId: tournamentRegistrations.categoryId, status: tournamentRegistrations.status, total: count() })
        .from(tournamentRegistrations)
        .where(and(
          inArray(tournamentRegistrations.categoryId, categoryIds),
          inArray(tournamentRegistrations.status, ['pending', 'approved']),
          isNull(tournamentRegistrations.deletedAt),
        ))
        .groupBy(tournamentRegistrations.categoryId, tournamentRegistrations.status),
      db.select({ id: draws.id, categoryId: draws.categoryId, published: draws.published })
        .from(draws)
        .where(inArray(draws.categoryId, categoryIds)),
    ])

    const pendingByCategory = new Map<string, number>()
    const approvedByCategory = new Map<string, number>()
    for (const row of registrationCounts) {
      const target = row.status === 'pending' ? pendingByCategory : approvedByCategory
      target.set(row.categoryId, Number(row.total))
    }

    // Em quadra agora: só torneios em andamento contam.
    const runningCategoryIds = new Set(categories.filter((c) => active.find((t) => t.id === c.tournamentId)?.status === 'in_progress').map((c) => c.id))
    const runningDrawIds = drawRows.filter((d) => runningCategoryIds.has(d.categoryId)).map((d) => d.id)
    const [live] = runningDrawIds.length
      ? await db.select({ total: count() }).from(matches)
        .where(and(inArray(matches.drawId, runningDrawIds), eq(matches.status, 'in_progress')))
      : [{ total: 0 }]

    return {
      liveMatches: Number(live?.total ?? 0),
      items: buildAttentionItems({ tournaments: active, categories, draws: drawRows, pendingByCategory, approvedByCategory }),
    }
  })
}
