import type { FastifyInstance } from 'fastify'
import { db } from '../db/index.js'
import { athleteAffiliations, draws, matches, matchLiveStates, matchResultEvents, matchResults, tournamentCategories, tournamentRegistrations, tournaments } from '../db/schema.js'
import { eq, and, asc, desc, inArray, isNull, ne } from 'drizzle-orm'
import { z } from 'zod'
import { MAX_COURTS } from '@birdie-atlas/validators'
import { randomUUID } from 'crypto'
import { separateGroups, separatePairs, separateSlots, type ClubMap } from '../domain/club-separation.js'
import { buildMatchDefs, buildSlots, hasThirdPlaceMatch, placeQualifierSlots, type MatchDef } from '../domain/bracket.js'
import { buildRoundRobinMatchDefs, computeRoundRobinStandings } from '../domain/round-robin.js'
import { buildDoubleEliminationDefs, planDoubleElimination } from '../domain/double-elimination.js'
import {
  buildSwissRoundDefs, computeSwissStandings, pairFirstRound, pairKey, pairSwissRound, planSwiss, swissProgress,
} from '../domain/swiss.js'
import {
  buildGroupKnockoutDefs, buildGroupMatchDefs, computeGroupStandings, distributeToGroups, groupLetter,
  planGroups, planGroupSlots, type GroupConfig, type SlotSource,
} from '../domain/groups.js'
import { awardTournamentPoints } from '../services/ranking-engine.js'
import { selectRegistrations } from '../db/registrations.js'
import { publicRegistrations } from './registrations.js'
import { compareCategoriesForPublication } from '../domain/bracket-order.js'
import { findOwnerTournament, isTournamentLocked, saveMatchResult, TOURNAMENT_LOCKED_MESSAGE, type Executor } from '../services/match-result.js'
import { fillGroupSlots } from '../services/knockout-slots.js'
import { changeKnockoutByes, changeKnockoutLayout, knockoutByesBodySchema, knockoutLayoutBodySchema } from '../services/knockout-byes.js'
import { loadCourtsState } from '../services/courts.js'
import { selectOpenQualifierSlots } from '../db/qualifier-slots.js'
import { syncQualifierSlots } from '../services/qualifier-slots.js'
import { checkCall } from '../domain/courts.js'
import { getLiveMatchView, liveBus } from '../services/live-match.js'
import { cancelMatch, reopenMatch } from '../services/match-cancel.js'

const upsertMatchResultSchema = z.object({
  sets: z.array(z.object({ setNumber: z.number(), score1: z.number(), score2: z.number() })),
  status: z.enum(['completed', 'walkover', 'retired']),
  // Confirma o ressorteio da eliminatória quando a correção muda um classificado de grupo.
  reseed: z.boolean().optional(),
})

const scheduleMatchSchema = z.object({
  scheduledAt: z.string().nullable(),
  courtNumber: z.number().int().min(1).max(MAX_COURTS).nullable(),
})

/** Partida a gravar; as de grupos e as de outros formatos saem com origem de vaga nula. */
type DrawMatchDef = MatchDef & { slot1Source?: SlotSource; slot2Source?: SlotSource }
type DrawWarning = { code: 'SAME_GROUP_FIRST_ROUND'; count: number }

type BuiltDraw =
  | { ok: true; defs: DrawMatchDef[]; config: GroupConfig | { rounds: number } | { reset: boolean } | null; warnings?: DrawWarning[] }
  | { ok: false; status?: 404 | 422; error: string; code: 'INVALID_GROUP_CONFIG' | 'INVALID_SWISS_CONFIG' | 'INVALID_DOUBLE_ELIMINATION_CONFIG' | 'CATEGORY_NOT_FOUND' | 'QUALIFIER_SLOTS_UNPLACEABLE' }

type DrawTx = Parameters<Parameters<typeof db.transaction>[0]>[0]

/** Clubes atuais (afiliação sem término) dos atletas de cada inscrição. */
async function loadClubs(tx: DrawTx, regs: readonly { id: string; athleteId: string; athlete2Id: string | null }[]): Promise<ClubMap> {
  const ids = [...new Set(regs.flatMap((r) => [r.athleteId, r.athlete2Id].filter((v): v is string => v !== null)))]
  if (!ids.length) return new Map()
  const rows = await tx.select({ athleteId: athleteAffiliations.athleteId, clubId: athleteAffiliations.clubId })
    .from(athleteAffiliations).where(and(inArray(athleteAffiliations.athleteId, ids), isNull(athleteAffiliations.endedAt)))
  const byAthlete = new Map<string, Set<string>>()
  for (const row of rows) byAthlete.set(row.athleteId, (byAthlete.get(row.athleteId) ?? new Set()).add(row.clubId))
  return new Map(regs.map((r) => [r.id, new Set([...(byAthlete.get(r.athleteId) ?? []), ...(r.athlete2Id ? byAthlete.get(r.athlete2Id) ?? [] : [])])]))
}

/** Monta as partidas conforme o formato da categoria (eliminação simples, todos contra todos ou fase de grupos). */
async function buildCategoryMatchDefs(
  tx: DrawTx,
  drawId: string,
  categoryId: string,
  confirmed: { id: string; seed: number | null; athleteId: string; athlete2Id: string | null }[],
  // Vagas de outra categoria: entram como inscritos sem cabeça e nunca recebem bye nem enfrentam outra vaga.
  openSlots: { id: string; seed: null }[],
  requested: {
    mode: 'random' | 'seeded'
    groupCount?: number | undefined
    groupSize?: number | undefined
    advancePerGroup?: number | undefined
    swissRounds?: number | undefined
    doubleEliminationReset?: boolean | undefined
    separateClubs?: boolean | undefined
  },
): Promise<BuiltDraw> {
  // Trava a categoria: formato e padrão do sorteio não mudam (PATCH) nem ela some (DELETE) enquanto a chave é montada.
  const [category] = await tx.select({ drawType: tournamentCategories.drawType, drawConfig: tournamentCategories.drawConfig })
    .from(tournamentCategories)
    .where(and(eq(tournamentCategories.id, categoryId), isNull(tournamentCategories.deletedAt)))
    .for('update')
  if (!category) return { ok: false, status: 404, error: 'Categoria não encontrada.', code: 'CATEGORY_NOT_FOUND' }
  // O que o sorteio não informa vem da configuração da categoria; `groupSize` no corpo substitui o número de grupos padrão.
  const defaults = category?.drawConfig ?? {}
  const options = {
    ...requested,
    groupCount: requested.groupCount ?? (requested.groupSize === undefined ? defaults.groupCount : undefined),
    advancePerGroup: requested.advancePerGroup ?? defaults.advancePerGroup,
    swissRounds: requested.swissRounds ?? defaults.swissRounds,
    doubleEliminationReset: requested.doubleEliminationReset ?? defaults.doubleEliminationReset,
  }
  const { mode } = options
  // Separar o mesmo clube (padrão: sim): só os sem cabeça de chave trocam de lugar (no modo aleatório, todos).
  const clubs: ClubMap = requested.separateClubs === false ? new Map() : await loadClubs(tx, confirmed)
  const movable = new Set(confirmed.filter((r) => mode === 'random' || r.seed === null).map((r) => r.id))
  if (category?.drawType === 'group_then_elimination') {
    const planned = planGroups({ entries: confirmed.length, groupCount: options.groupCount, groupSize: options.groupSize, advancePerGroup: options.advancePerGroup })
    if (!planned.ok) return { ok: false, error: planned.error, code: 'INVALID_GROUP_CONFIG' }
    const groups = separateGroups(distributeToGroups(confirmed, planned.plan.sizes, mode), movable, clubs)
    // A eliminatória nasce no sorteio, com vagas vazias identificadas pela origem (grupo + colocação).
    const { slots, sameGroupFirstRound } = planGroupSlots(groups.map((_, i) => groupLetter(i)), planned.plan.advancePerGroup)
    const groupDefs = buildGroupMatchDefs(drawId, groups, planned.plan.knockoutRounds).map((d) => ({ ...d, slot1Source: null, slot2Source: null }))
    return {
      ok: true,
      defs: [...groupDefs, ...buildGroupKnockoutDefs(drawId, slots, { thirdPlace: hasThirdPlaceMatch(confirmed.length) })],
      config: {
        groupCount: planned.plan.groupCount,
        advancePerGroup: planned.plan.advancePerGroup,
        ...(sameGroupFirstRound > 0 ? { sameGroupFirstRound } : {}),
      },
      warnings: sameGroupFirstRound > 0 ? [{ code: 'SAME_GROUP_FIRST_ROUND', count: sameGroupFirstRound }] : [],
    }
  }
  if (category?.drawType === 'double_elimination') {
    const planned = planDoubleElimination(confirmed.length)
    if (!planned.ok) return { ok: false, error: planned.error, code: 'INVALID_DOUBLE_ELIMINATION_CONFIG' }
    const reset = options.doubleEliminationReset ?? true
    return { ok: true, defs: buildDoubleEliminationDefs(drawId, confirmed, mode, reset), config: { reset } }
  }
  if (category?.drawType === 'swiss') {
    const planned = planSwiss({ entries: confirmed.length, rounds: options.swissRounds })
    if (!planned.ok) return { ok: false, error: planned.error, code: 'INVALID_SWISS_CONFIG' }
    // Só a rodada 1 existe; as seguintes saem de POST /draws/:drawId/swiss/next-round.
    return { ok: true, defs: buildSwissRoundDefs(drawId, planned.rounds, 1, separatePairs(pairFirstRound(confirmed, mode), movable, clubs)), config: { rounds: planned.rounds } }
  }
  if (category?.drawType === 'round_robin') {
    // Ordem de saída do círculo: sorteada; com cabeças de chave, elas ficam nas primeiras posições (por ordem).
    const ordered = mode === 'seeded'
      ? [...confirmed].sort((a, b) => (a.seed ?? Number.MAX_SAFE_INTEGER) - (b.seed ?? Number.MAX_SAFE_INTEGER))
      : [...confirmed].sort(() => Math.random() - 0.5)
    return { ok: true, defs: buildRoundRobinMatchDefs(drawId, ordered.map((r) => r.id)), config: null }
  }
  const placed = placeQualifierSlots(
    buildSlots([...confirmed, ...openSlots], mode),
    openSlots.map((s) => s.id),
    mode === 'seeded' ? confirmed.filter((r) => r.seed !== null).map((r) => r.id) : [],
  )
  // Trocar dois inscritos comuns não muda quem enfrenta bye ou vaga de outra categoria.
  const slots = placed && separateSlots(placed, movable, clubs)
  if (!slots) {
    return { ok: false, status: 422, error: 'Não há inscritos suficientes para que cada vaga de outra categoria tenha adversário.', code: 'QUALIFIER_SLOTS_UNPLACEABLE' }
  }
  return { ok: true, defs: buildMatchDefs(drawId, slots, { thirdPlace: hasThirdPlaceMatch(confirmed.length + openSlots.length) }), config: null }
}

const generateDrawSchema = z.object({
  mode: z.enum(['random', 'seeded']).default('seeded'),
  // Grupos + eliminatória (ignorados nos outros formatos): número de grupos OU pessoas por grupo, e classificados por grupo.
  groupCount: z.number().int().optional(),
  groupSize: z.number().int().optional(),
  advancePerGroup: z.number().int().optional(),
  // Suíço (ignorado nos outros formatos): número de rodadas (padrão ⌈log₂ inscritos⌉).
  swissRounds: z.number().int().optional(),
  // Eliminação dupla: se a grande final tem reset (padrão: sim).
  doubleEliminationReset: z.boolean().optional(),
  // Separa inscritos do mesmo clube (melhor esforço) em chave, grupos e 1ª rodada do suíço. Padrão: sim.
  separateClubs: z.boolean().default(true),
})

const drawIdParams = z.object({ drawId: z.string().trim().min(1) })
const categoryIdParams = z.object({ categoryId: z.string().trim().min(1) })
const matchIdParams = z.object({ matchId: z.string().trim().min(1) })
const tournamentIdParams = z.object({ tournamentId: z.string().trim().min(1) })

/** Apaga as partidas da chave com resultados e placar ao vivo. Devolve as que estavam em andamento. */
async function deleteDrawMatches(tx: Executor, drawId: string): Promise<string[]> {
  const existing = await tx.select({ id: matches.id, status: matches.status }).from(matches).where(eq(matches.drawId, drawId))
  const ids = existing.map((m) => m.id)
  if (ids.length) {
    await tx.delete(matchLiveStates).where(inArray(matchLiveStates.matchId, ids))
    await tx.delete(matchResults).where(inArray(matchResults.matchId, ids))
  }
  await tx.delete(matches).where(eq(matches.drawId, drawId))
  return existing.filter((m) => m.status === 'in_progress').map((m) => m.id)
}

/** Avisa o placar ao vivo que as partidas em andamento deixaram de existir. */
async function announceCancelled(categoryId: string, matchIds: string[]): Promise<void> {
  if (!matchIds.length) return
  const [owner] = await db.select({ tournamentId: tournamentCategories.tournamentId })
    .from(tournamentCategories).where(eq(tournamentCategories.id, categoryId))
  if (owner) for (const id of matchIds) liveBus.publish(owner.tournamentId, { type: 'match-ended', matchId: id, reason: 'cancelled' })
}

export async function drawsRoutes(app: FastifyInstance) {
  app.get('/tournaments/categories/:categoryId/draws', async (request) => {
    const { categoryId } = categoryIdParams.parse(request.params)
    return db.select().from(draws).where(eq(draws.categoryId, categoryId))
  })

  app.post('/draws/generate/:categoryId', async (request, reply) => {
    const { categoryId } = categoryIdParams.parse(request.params)
    const body = generateDrawSchema.parse(request.body ?? {})
    const { mode } = body

    const confirmed = await selectRegistrations(and(eq(tournamentRegistrations.categoryId, categoryId), eq(tournamentRegistrations.status, 'approved')))
    const openSlots = await selectOpenQualifierSlots(db, categoryId)
    if (confirmed.length + openSlots.length < 2) return reply.status(400).send({ error: 'Need at least 2 approved registrations' })

    const drawId = randomUUID()
    const outcome = await db.transaction(async (tx) => {
      const built = await buildCategoryMatchDefs(tx, drawId, categoryId, confirmed, openSlots, body)
      if (!built.ok) return built
      const [row] = await tx.insert(draws).values({ id: drawId, categoryId, drawMode: mode, config: built.config }).returning()
      await tx.insert(matches).values(built.defs)
      return { ok: true as const, draw: row, matchCount: built.defs.length, warnings: built.warnings ?? [] }
    })
    if (!outcome.ok) return reply.status(outcome.status ?? 422).send({ error: outcome.error, code: outcome.code })
    return reply.status(201).send({ draw: outcome.draw, matchCount: outcome.matchCount, mode, warnings: outcome.warnings })
  })

  app.post('/draws/:drawId/redraw', async (request, reply) => {
    const { drawId } = drawIdParams.parse(request.params)
    const body       = generateDrawSchema.parse(request.body ?? {})
    const { mode }   = body

    const [draw] = await db.select().from(draws).where(eq(draws.id, drawId))
    if (!draw) return reply.status(404).send({ error: 'Draw not found' })

    // Block redraw when draw is published
    if (draw.published) {
      return reply.status(409).send({
        error: 'Cannot redraw a published draw. Unpublish it first.',
        code: 'DRAW_PUBLISHED',
      })
    }

    // Valida antes de apagar: uma refação que falha não pode destruir a chave atual.
    const confirmed = await selectRegistrations(and(eq(tournamentRegistrations.categoryId, draw.categoryId), eq(tournamentRegistrations.status, 'approved')))
    const openSlots = await selectOpenQualifierSlots(db, draw.categoryId)
    if (confirmed.length + openSlots.length < 2) return reply.status(400).send({ error: 'Need at least 2 approved registrations' })

    // Apagar a chave antiga e gravar a nova é uma operação só: ou troca inteira, ou nada.
    // A chave nova é montada (e validada) antes de apagar a atual, com a categoria travada.
    let liveMatchIds: string[] = []
    const outcome = await db.transaction(async (tx) => {
      const built = await buildCategoryMatchDefs(tx, drawId, draw.categoryId, confirmed, openSlots, body)
      if (!built.ok) return built
      const matchDefs = built.defs
      liveMatchIds = await deleteDrawMatches(tx, drawId)
      await tx.insert(matches).values(matchDefs)
      // Mudou a chave: se esta categoria é origem de vagas, as categorias destino seguem o novo estado.
      await syncQualifierSlots(tx, draw.categoryId)

      const [row] = await tx.update(draws)
        .set({ drawMode: mode, config: built.config, published: false, generatedAt: new Date(), updatedAt: new Date() })
        .where(eq(draws.id, drawId))
        .returning()
      return { ok: true as const, row, matchCount: matchDefs.length, warnings: built.warnings ?? [] }
    })
    if (!outcome.ok) return reply.status(outcome.status ?? 422).send({ error: outcome.error, code: outcome.code })
    const updated = outcome.row

    await announceCancelled(draw.categoryId, liveMatchIds)

    return reply.status(200).send({ draw: updated, matchCount: outcome.matchCount, mode, warnings: outcome.warnings })
  })

  // Apaga a chave da categoria (partidas, resultados e placar ao vivo) para gerar de novo do zero.
  // Mesmas travas do ressorteio: chave publicada (despublique antes) e torneio encerrado ou cancelado.
  app.delete('/draws/:drawId', async (request, reply) => {
    const { drawId } = drawIdParams.parse(request.params)
    const result = await db.transaction(async (tx) => {
      const [draw] = await tx.select().from(draws).where(eq(draws.id, drawId)).for('update')
      if (!draw) return { status: 404, body: { error: 'Chave não encontrada.', code: 'DRAW_NOT_FOUND' } } as const
      if (draw.published) {
        return { status: 409, body: { error: 'Despublique a chave antes de apagá-la.', code: 'DRAW_PUBLISHED' } } as const
      }
      const owner = await findOwnerTournament(tx, draw.id)
      if (owner && isTournamentLocked(owner.status)) {
        return { status: 409, body: { error: TOURNAMENT_LOCKED_MESSAGE, code: 'TOURNAMENT_LOCKED' } } as const
      }
      const liveIds = await deleteDrawMatches(tx, drawId)
      await tx.delete(draws).where(eq(draws.id, drawId))
      // Sem chave, as categorias destino das vagas desta categoria voltam ao estado aberto.
      await syncQualifierSlots(tx, draw.categoryId)
      return { status: 204, categoryId: draw.categoryId, liveIds } as const
    })
    if (result.status !== 204) return reply.status(result.status).send(result.body)
    await announceCancelled(result.categoryId, result.liveIds)
    return reply.status(204).send()
  })

  app.post('/draws/:drawId/migrate-next-match-id', async (request) => {
    const { drawId } = drawIdParams.parse(request.params)
    const allMatches = await db.select().from(matches).where(eq(matches.drawId, drawId))
    // Só vale para chaves de eliminação simples: outros formatos (round_label gravado) não encadeiam partidas.
    if (allMatches.some((m) => m.roundLabel !== null)) return { updated: 0, total: allMatches.length }
    let updated = 0
    for (const match of allMatches) {
      if (match.round === 1) continue
      const next = allMatches.find((m) => m.round === match.round - 1 && m.position === Math.ceil(match.position / 2))
      if (next && match.nextMatchId !== next.id) {
        await db.update(matches).set({ nextMatchId: next.id }).where(eq(matches.id, match.id))
        updated++
      }
    }
    return { updated, total: allMatches.length }
  })

  // Classificação do todos contra todos e dos grupos (público). Eliminação simples: lista vazia.
  app.get('/draws/:drawId/standings', async (request, reply) => {
    const { drawId } = drawIdParams.parse(request.params)
    const [draw] = await db.select().from(draws).where(eq(draws.id, drawId))
    if (!draw) return reply.status(404).send({ error: 'Draw not found', code: 'DRAW_NOT_FOUND' })
    const [category] = await db.select({ drawType: tournamentCategories.drawType, drawConfig: tournamentCategories.drawConfig }).from(tournamentCategories).where(eq(tournamentCategories.id, draw.categoryId))
    const tiebreak = category?.drawConfig?.tiebreak ?? 'bwf'
    if (category?.drawType !== 'round_robin' && category?.drawType !== 'group_then_elimination' && category?.drawType !== 'swiss') {
      return { rows: [], groups: [] }
    }

    const drawMatches = await db.select().from(matches).where(eq(matches.drawId, drawId))
    const setRows = drawMatches.length
      ? await db.select().from(matchResults).where(inArray(matchResults.matchId, drawMatches.map((m) => m.id)))
      : []
    const setsByMatchId = new Map<string, { score1: number; score2: number }[]>()
    for (const s of setRows) setsByMatchId.set(s.matchId, [...(setsByMatchId.get(s.matchId) ?? []), s])

    if (category.drawType === 'group_then_elimination') {
      return { rows: [], groups: computeGroupStandings(drawMatches, setsByMatchId, tiebreak) }
    }
    const regIds = [...new Set(drawMatches.flatMap((m) => [m.registration1Id, m.registration2Id]).filter((v): v is string => v !== null))]
    if (category.drawType === 'swiss') {
      const swissRows = computeSwissStandings(regIds, drawMatches, setsByMatchId).map((row, i) => ({ position: i + 1, ...row }))
      const total = (draw.config as { rounds?: number } | null)?.rounds ?? 0
      return { rows: swissRows, groups: [], rounds: swissProgress(drawMatches, total) }
    }
    const rows = computeRoundRobinStandings(regIds, drawMatches, setsByMatchId, tiebreak).map((row, i) => ({ position: i + 1, ...row }))
    return { rows, groups: [] }
  })

  // Grupos + eliminatória: cria a eliminatória com os classificados, quando os grupos terminam.
  app.post('/draws/:drawId/knockout', async (request, reply) => {
    const { drawId } = drawIdParams.parse(request.params)
    // Uma transação com a chave travada (FOR UPDATE): dois cliques ou um retry não geram a fase duas vezes.
    const result = await db.transaction(async (tx) => {
        const [draw] = await tx.select().from(draws).where(eq(draws.id, drawId)).for('update')
    if (!draw) return { status: 404, body: { error: 'Draw not found', code: 'DRAW_NOT_FOUND' } }
    const owner = await findOwnerTournament(tx, draw.id)
    if (owner && isTournamentLocked(owner.status)) {
      return { status: 409, body: { error: TOURNAMENT_LOCKED_MESSAGE, code: 'TOURNAMENT_LOCKED' } }
    }
    const [category] = await tx.select().from(tournamentCategories).where(eq(tournamentCategories.id, draw.categoryId))
    if (category?.drawType !== 'group_then_elimination') {
      return { status: 409, body: { error: 'Esta categoria não tem fase de grupos.', code: 'NOT_GROUP_FORMAT' } }
    }
    const config = draw.config as GroupConfig | null
    if (!config) return { status: 409, body: { error: 'A chave não tem configuração de grupos. Sorteie de novo.', code: 'MISSING_GROUP_CONFIG' } }

    const drawMatches = await tx.select().from(matches).where(eq(matches.drawId, drawId))
    if (drawMatches.some((m) => m.stage === 'knockout')) {
      return { status: 409, body: { error: 'A eliminatória já foi gerada.', code: 'KNOCKOUT_ALREADY_GENERATED' } }
    }
    // Chave sorteada antes de a eliminatória nascer com o sorteio: cria as vagas vazias (grupo + colocação), sem mexer
    // nos grupos, e preenche já as dos grupos terminados. Os números de rodada dos grupos já deixam espaço para ela.
    const groupMatches = drawMatches.filter((m) => m.stage === 'group')
    const groupKeys = [...new Set(groupMatches.map((m) => m.groupKey).filter((k): k is string => !!k))].sort()
    if (groupKeys.length === 0) return { status: 409, body: { error: 'A chave não tem partidas de grupos. Sorteie de novo.', code: 'MISSING_GROUP_CONFIG' } }
    const entryCount = new Set(groupMatches.flatMap((m) => [m.registration1Id, m.registration2Id]).filter((v): v is string => v !== null)).size
    const { slots } = planGroupSlots(groupKeys, config.advancePerGroup)
    const defs = buildGroupKnockoutDefs(drawId, slots, { thirdPlace: hasThirdPlaceMatch(entryCount) })
    if (Math.min(...groupMatches.map((m) => m.round)) <= Math.max(...defs.map((d) => d.round))) {
      return { status: 409, body: { error: 'As rodadas dos grupos não deixam espaço para a eliminatória. Sorteie de novo.', code: 'GROUP_ROUNDS_CONFLICT' } }
    }
    await tx.insert(matches).values(defs)
    let filled = 0
    for (const key of groupKeys) filled += (await fillGroupSlots(tx, drawId, key)).length
    return { status: 201, body: { matchCount: defs.length, filledMatches: filled } }
    })
    return reply.status(result.status).send(result.body)
  })

  // Muda quais partidas da primeira fase da eliminatória ficam com W.O. (escrita: o guard global exige admin).
  app.put('/draws/:drawId/knockout/byes', async (request, reply) => {
    const { drawId } = drawIdParams.parse(request.params)
    const body = knockoutByesBodySchema.parse(request.body)
    const result = await db.transaction((tx) => changeKnockoutByes(tx, drawId, body.byePositions))
    return reply.status(result.status).send(result.body)
  })

  // Edição manual da primeira fase da eliminatória: a vaga de cada lado (escrita: o guard global exige admin).
  app.put('/draws/:drawId/knockout/layout', async (request, reply) => {
    const { drawId } = drawIdParams.parse(request.params)
    const body = knockoutLayoutBodySchema.parse(request.body)
    // dryRun: roda tudo na transação para calcular os avisos e desfaz no fim.
    class Rollback extends Error {}
    let result: Awaited<ReturnType<typeof changeKnockoutLayout>> | undefined
    try {
      await db.transaction(async (tx) => {
        result = await changeKnockoutLayout(tx, drawId, body.slots, body.schedule)
        // Recusa depois de gravar (horário inválido) também desfaz a chave.
        if (body.dryRun || result.status !== 200) throw new Rollback()
      })
    } catch (err) {
      if (!(err instanceof Rollback)) throw err
    }
    if (!result) return reply.status(500).send({ error: 'Falha ao editar a chave.' })
    return reply.status(result.status).send(result.body)
  })

  // Suíço: gera a próxima rodada, pareando por classificação sem repetir adversário, quando a atual termina.
  app.post('/draws/:drawId/swiss/next-round', async (request, reply) => {
    const { drawId } = drawIdParams.parse(request.params)
    // Uma transação com a chave travada (FOR UPDATE): dois cliques ou um retry não geram a fase duas vezes.
    const result = await db.transaction(async (tx) => {
        const [draw] = await tx.select().from(draws).where(eq(draws.id, drawId)).for('update')
    if (!draw) return { status: 404, body: { error: 'Draw not found', code: 'DRAW_NOT_FOUND' } }
    const owner = await findOwnerTournament(tx, draw.id)
    if (owner && isTournamentLocked(owner.status)) {
      return { status: 409, body: { error: TOURNAMENT_LOCKED_MESSAGE, code: 'TOURNAMENT_LOCKED' } }
    }
    const [category] = await db.select({ drawType: tournamentCategories.drawType }).from(tournamentCategories).where(eq(tournamentCategories.id, draw.categoryId))
    if (category?.drawType !== 'swiss') return { status: 409, body: { error: 'Esta categoria não é suíço.', code: 'NOT_SWISS_FORMAT' } }
    const total = (draw.config as { rounds?: number } | null)?.rounds
    if (!total) return { status: 409, body: { error: 'A chave não tem número de rodadas. Sorteie de novo.', code: 'MISSING_SWISS_CONFIG' } }

    const drawMatches = await tx.select().from(matches).where(eq(matches.drawId, drawId))
    const progress = swissProgress(drawMatches, total)
    if (progress.generated >= total) {
      return { status: 409, body: { error: 'Todas as rodadas já foram geradas.', code: 'SWISS_ROUNDS_COMPLETE' } }
    }
    const pending = drawMatches.filter((m) => !['completed', 'walkover', 'retired', 'cancelled'].includes(m.status) && m.registration1Id && m.registration2Id)
    if (pending.length > 0) {
      return { status: 409, body: {
        error: `Ainda há ${pending.length} partida(s) da rodada ${progress.generated} sem resultado.`,
        code: 'ROUND_NOT_FINISHED',
        details: { pending: pending.length },
      } }
    }

    const setRows = await tx.select().from(matchResults).where(inArray(matchResults.matchId, drawMatches.map((m) => m.id)))
    const setsByMatchId = new Map<string, { score1: number; score2: number }[]>()
    for (const s of setRows) setsByMatchId.set(s.matchId, [...(setsByMatchId.get(s.matchId) ?? []), s])

    const regIds = [...new Set(drawMatches.flatMap((m) => [m.registration1Id, m.registration2Id]).filter((v): v is string => v !== null))]
    const ranked = computeSwissStandings(regIds, drawMatches, setsByMatchId).map((r) => r.registrationId)
    const played = new Set(drawMatches.filter((m) => m.registration1Id && m.registration2Id).map((m) => pairKey(m.registration1Id!, m.registration2Id!)))
    const byeHistory = new Set(drawMatches.filter((m) => (m.registration1Id === null) !== (m.registration2Id === null)).map((m) => (m.registration1Id ?? m.registration2Id)!))

    const pairing = pairSwissRound(ranked, played, byeHistory)
    const defs = buildSwissRoundDefs(drawId, total, progress.generated + 1, pairing)
    await tx.insert(matches).values(defs)
    return { status: 201, body: {
      round: progress.generated + 1,
      matchCount: defs.length,
      bye: pairing.bye,
      rematches: pairing.rematches,
    } }
    })
    return reply.status(result.status).send(result.body)
  })

  app.get('/draws/:drawId/matches', async (request) => {
    const { drawId } = drawIdParams.parse(request.params)
    return db.select().from(matches).where(eq(matches.drawId, drawId))
  })

  app.post('/draws/:drawId/publish', async (request, reply) => {
    const { drawId } = drawIdParams.parse(request.params)
    const [draw] = await db.select().from(draws).where(eq(draws.id, drawId))
    if (!draw) return reply.status(404).send({ error: 'Draw not found' })
    const [updated] = await db.update(draws).set({ published: true, updatedAt: new Date() }).where(eq(draws.id, drawId)).returning()
    return updated
  })

  app.post('/draws/:drawId/unpublish', async (request, reply) => {
    const { drawId } = drawIdParams.parse(request.params)
    const [draw] = await db.select().from(draws).where(eq(draws.id, drawId))
    if (!draw) return reply.status(404).send({ error: 'Draw not found' })
    const [updated] = await db.update(draws).set({ published: false, updatedAt: new Date() }).where(eq(draws.id, drawId)).returning()
    return updated
  })

  // Distribui os pontos do torneio pelas regras de pontos dos rankings (ver services/ranking-engine.ts)
  app.post('/tournaments/:tournamentId/award-points', async (request, reply) => {
    const { tournamentId } = tournamentIdParams.parse(request.params)

    const [tournament] = await db.select().from(tournaments).where(and(eq(tournaments.id, tournamentId), isNull(tournaments.deletedAt)))
    if (!tournament) return reply.status(404).send({ error: 'Tournament not found', code: 'TOURNAMENT_NOT_FOUND' })
    if (tournament.pointsAwarded) {
      return reply.status(409).send({ error: 'Os pontos deste torneio já foram distribuídos.', code: 'POINTS_ALREADY_AWARDED' })
    }

    const result = await awardTournamentPoints(tournament)
    if (!result.ok) {
      const status = result.code === 'TOURNAMENT_NOT_FINISHED' ? 409 : 422
      return reply.status(status).send({ error: result.message, code: result.code, details: result.details })
    }
    return { awarded: result.awarded, rankings: result.rankings, skipped: result.skipped }
  })
  app.patch('/draws/matches/:matchId/schedule', async (request, reply) => {
    const { matchId } = matchIdParams.parse(request.params)
    const body = scheduleMatchSchema.parse(request.body)
    const [match] = await db.select().from(matches).where(eq(matches.id, matchId))
    if (!match) return reply.status(404).send({ error: 'Match not found' })
    // Pendente indo para outra quadra é uma chamada: mesmas regras do `/call` (livre, permitida, atleta livre).
    if (match.status === 'pending' && body.courtNumber !== null && body.courtNumber !== match.courtNumber) {
      const blocked = await db.transaction(async (tx) => {
        await tx.select({ id: matches.id }).from(matches).where(eq(matches.id, matchId)).for('update')
        const owner = await findOwnerTournament(tx, match.drawId)
        if (!owner) return null
        const [t] = await tx.select({ courtCount: tournaments.courtCount }).from(tournaments).where(eq(tournaments.id, owner.id)).for('update')
        if (!t?.courtCount) return null // quadras não configuradas: edição livre, como antes
        const state = await loadCourtsState(tx, owner.id, true)
        const current = state.matches.find((m) => m.id === matchId)
        if (!current) return null
        const check = checkCall({ match: { ...current, courtNumber: null }, courtCount: t.courtCount, ...state, requestedCourt: body.courtNumber as number })
        // Lado faltando não impede marcar a quadra na agenda; o resto vale.
        if (check.ok || check.code === 'MATCH_NOT_READY') return null
        return check
      })
      if (blocked) return reply.status(blocked.status).send({ error: blocked.error, code: blocked.code })
    }
    const [updated] = await db.update(matches)
      .set({ scheduledAt: body.scheduledAt ? new Date(body.scheduledAt) : null, courtNumber: body.courtNumber, plannedCourt: null, updatedAt: new Date() })
      .where(eq(matches.id, matchId)).returning()
    // Quadra mudou com a partida ao vivo: o painel público acompanha.
    if (updated && updated.status === 'in_progress') {
      const view = await getLiveMatchView(db, matchId)
      if (view) liveBus.publish(view.tournamentId, { type: 'match', match: view })
    }
    return updated
  })

  // A lógica vive em services/match-result.ts: a mesma função encerra partidas ao vivo (routes/live.ts).
  app.post('/draws/matches/:matchId/result', async (request, reply) => {
    const { matchId } = matchIdParams.parse(request.params)
    const body = upsertMatchResultSchema.parse(request.body)

    const saved = await db.transaction((tx) => saveMatchResult(tx, matchId, { sets: body.sets, status: body.status }, 'dialog', { reseed: body.reseed }))
    if (!saved.ok) return reply.status(saved.status).send({ error: saved.error, ...(saved.code ? { code: saved.code } : {}) })

    // Quem acompanha o torneio ao vivo atualiza a chave (e some o placar provisório, se havia).
    if (saved.tournamentId) {
      liveBus.publish(saved.tournamentId, { type: 'match-ended', matchId, reason: 'finished' })
      for (const resetId of saved.resetMatchIds) liveBus.publish(saved.tournamentId, { type: 'match-ended', matchId: resetId, reason: 'cancelled' })
    }
    return { match: saved.match, results: saved.results }
  })

  // Cancela o resultado: a partida volta a pendente e a cascata desfaz o que dependia dele (mesmas travas da gravação).
  app.delete('/draws/matches/:matchId/result', async (request, reply) => {
    const { matchId } = matchIdParams.parse(request.params)
    const { reseed } = z.object({ reseed: z.enum(['true']).optional() }).parse(request.query)
    const saved = await db.transaction((tx) => saveMatchResult(tx, matchId, null, 'dialog', { reseed: reseed === 'true' }))
    if (!saved.ok) return reply.status(saved.status).send({ error: saved.error, ...(saved.code ? { code: saved.code } : {}) })
    if (saved.tournamentId) {
      liveBus.publish(saved.tournamentId, { type: 'match-ended', matchId, reason: 'cancelled' })
      for (const resetId of saved.resetMatchIds) liveBus.publish(saved.tournamentId, { type: 'match-ended', matchId: resetId, reason: 'cancelled' })
    }
    return { match: saved.match, resetMatchIds: saved.resetMatchIds }
  })

  // Cancela a partida com motivo (não decide a chave: ninguém avança). Com resultado, exige confirmar e desfaz como a correção.
  app.post('/draws/matches/:matchId/cancel', async (request, reply) => {
    const { matchId } = matchIdParams.parse(request.params)
    const body = z.object({
      reason: z.string().trim().min(3, 'Informe o motivo do cancelamento.').max(300),
      confirmResult: z.boolean().optional(),
      reseed: z.boolean().optional(),
    }).parse(request.body)
    const done = await db.transaction((tx) => cancelMatch(tx, matchId, body))
    if (!done.ok) return reply.status(done.status).send({ error: done.error, ...(done.code ? { code: done.code } : {}) })
    if (done.tournamentId) {
      for (const id of [matchId, ...done.resetMatchIds]) liveBus.publish(done.tournamentId, { type: 'match-ended', matchId: id, reason: 'cancelled' })
    }
    return { match: done.match, resetMatchIds: done.resetMatchIds }
  })

  // Reabre uma partida cancelada: volta a pendente e o motivo some.
  app.post('/draws/matches/:matchId/reopen', async (request, reply) => {
    const { matchId } = matchIdParams.parse(request.params)
    const done = await db.transaction((tx) => reopenMatch(tx, matchId))
    if (!done.ok) return reply.status(done.status).send({ error: done.error, ...(done.code ? { code: done.code } : {}) })
    return { match: done.match }
  })

  // Histórico de gravações do resultado (admin, ADMIN_ONLY_READS), da mais recente para a mais antiga.
  app.get('/draws/matches/:matchId/result-history', async (request, reply) => {
    const { matchId } = matchIdParams.parse(request.params)
    const [match] = await db.select({ id: matches.id }).from(matches).where(eq(matches.id, matchId))
    if (!match) return reply.status(404).send({ error: 'Match not found', code: 'MATCH_NOT_FOUND' })
    const rows = await db.select().from(matchResultEvents).where(eq(matchResultEvents.matchId, matchId))
      .orderBy(desc(matchResultEvents.createdAt), desc(matchResultEvents.id))
    return rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() }))
  })

  // Público: todas as chaves publicadas do torneio de uma vez (página de divulgação / PDF).
  // Só nomes de atletas (publicRegistrations); chaves não publicadas e categorias sem chave ficam de fora.
  app.get('/tournaments/:id/brackets', async (request, reply) => {
    const { id } = z.object({ id: z.string().trim().min(1) }).parse(request.params)
    const [tournament] = await db.select({ id: tournaments.id }).from(tournaments)
      .where(and(eq(tournaments.id, id), isNull(tournaments.deletedAt), ne(tournaments.status, 'draft')))
    if (!tournament) return reply.status(404).send({ error: 'Torneio não encontrado.', code: 'TOURNAMENT_NOT_FOUND' })
    const categories = await db.select().from(tournamentCategories)
      .where(and(eq(tournamentCategories.tournamentId, id), isNull(tournamentCategories.deletedAt)))
    if (!categories.length) return []
    const drawRows = await db.select().from(draws)
      .where(and(inArray(draws.categoryId, categories.map((c) => c.id)), eq(draws.published, true)))
      .orderBy(asc(draws.generatedAt))
    // Uma chave por categoria (a mais antiga), como a agenda e o encerramento.
    const drawByCategory = new Map<string, typeof drawRows[number]>()
    for (const d of drawRows) if (!drawByCategory.has(d.categoryId)) drawByCategory.set(d.categoryId, d)
    const published = categories.filter((c) => drawByCategory.has(c.id)).sort(compareCategoriesForPublication)
    if (!published.length) return []
    const drawIds = published.map((c) => drawByCategory.get(c.id)!.id)
    // Um parâmetro por chave (não por partida): torneio grande tem milhares de partidas.
    const matchRows = await db.select().from(matches).where(inArray(matches.drawId, drawIds))
    const resultRows = await db.select({ result: matchResults, drawId: matches.drawId }).from(matchResults)
      .innerJoin(matches, eq(matches.id, matchResults.matchId))
      .where(inArray(matches.drawId, drawIds))
    const regs = await publicRegistrations(published.map((c) => c.id))
    const group = <T, K>(rows: T[], key: (row: T) => K) => {
      const map = new Map<K, T[]>()
      for (const row of rows) map.set(key(row), [...(map.get(key(row)) ?? []), row])
      return map
    }
    const matchesByDraw = group(matchRows, (m) => m.drawId)
    const resultsByDraw = group(resultRows, (r) => r.drawId)
    const regsByCategory = group(regs, (r) => r.categoryId)
    return published.map((c) => {
      const draw = drawByCategory.get(c.id)!
      return {
        category: { id: c.id, name: c.name, discipline: c.discipline, drawType: c.drawType },
        draw: { id: draw.id, config: draw.config },
        matches: matchesByDraw.get(draw.id) ?? [],
        registrations: regsByCategory.get(c.id) ?? [],
        results: (resultsByDraw.get(draw.id) ?? []).map((r) => r.result),
      }
    })
  })

  app.get('/draws/matches/:matchId/result', async (request) => {
    const { matchId } = matchIdParams.parse(request.params)
    return db.select().from(matchResults).where(eq(matchResults.matchId, matchId))
  })
}
