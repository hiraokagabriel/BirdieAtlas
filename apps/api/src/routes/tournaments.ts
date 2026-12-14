import type { FastifyInstance, FastifyRequest } from 'fastify'
import { db } from '../db/index.js'
import { loadCourtsState } from '../services/courts.js'
import { holdsCourt } from '../domain/courts.js'
import {
  tournaments, tournamentCategories, tournamentRegistrations,
  draws, matches, matchResults, athletes, tenants, pairs, images,
} from '../db/schema.js'
import { eq, ne, and, or, sql, inArray, isNull, isNotNull, asc, desc, count, getTableColumns } from 'drizzle-orm'
import { alias } from 'drizzle-orm/pg-core'
import { z } from 'zod'
import { randomUUID } from 'crypto'
import {
  TOURNAMENT_TRANSITIONS,
  canTransitionTournament,
  tournamentLevelSchema,
  dedicatedTransitionEndpoint,
  isTournamentRevert,
  paginationQuerySchema,
  tournamentTransitionBodySchema,
  tournamentStatusSchema,
  roundScoringSchema,
  scoringRuleSchema,
  categoryDrawConfigSchema,
  tiebreakRuleSchema,
  qualifierSlotsSchema,
  type ScoringRule,
  courtCountSchema, categoryCourtsSchema,
  tournamentBrandingSchema,
} from '@birdie-atlas/validators'
import { isCompleteCategoryOrder } from '../domain/bracket-order.js'
import { categoryChangeBlock, qualifierDemandOf } from '../domain/category-config.js'
import { diffQualifierPlacements, validateQualifierConfig, type CategoryRef } from '../domain/qualifier-slots.js'
import { qualifierLabels } from '../db/qualifier-slots.js'
import { syncQualifierSlots } from '../services/qualifier-slots.js'
import { selectRegistrations } from '../db/registrations.js'
import { isAdminRequest } from '../middleware/admin-guard.js'
import { createSnapshot, deleteSnapshot, duplicateTournament, importFromTournament, listSnapshots, restoreSnapshot, type CopyOutcome } from '../services/tournament-copy.js'
import { acceptedChildTenantIds } from '../services/tenant-links.js'
import { paginate } from '../domain/pagination.js'
import { computeDrawPlacements, DRAW_FORMATS } from '../domain/placements.js'
import { applyTiebreak } from '../services/tiebreak.js'
import { isTournamentLocked, TOURNAMENT_LOCKED_MESSAGE } from '../services/match-result.js'
import { isDrawFinished } from '../domain/groups.js'
import { recalculateParentRankings, revokeTournamentPoints } from '../services/ranking-engine.js'
import { requestTenantId } from '../middleware/tenant-scope.js'
import { imagesRoutes } from './images.js'

const listTournamentsQuerySchema = paginationQuerySchema
  .extend({
    public: z.enum(['true', 'false']).optional(),
    status: tournamentStatusSchema.optional(),
    // Fase C: também os torneios públicos dos filhos com vínculo aceito (só com public=true).
    children: z.enum(['true', 'false']).optional(),
    // Ordem por data de início: mais recentes primeiro (padrão) ou mais antigos primeiro.
    sort: z.enum(['asc', 'desc']).optional(),
  })
  .refine((query) => query.children !== 'true' || query.public === 'true', {
    message: 'children=true exige public=true.',
    path: ['children'],
  })

const createTournamentSchema = z.object({
  name: z.string().min(1),
  slug: z.string().min(1),
  level: tournamentLevelSchema.default('state'),
  kind: z.enum(['official', 'friendly']).default('official'),
  city: z.string().optional(),
  state: z.string().optional(),
  location: z.string().optional(),
  startDate: z.string().date(),
  endDate: z.string().date(),
  registrationDeadline: z.string().date().nullable().optional(),
  courtCount: courtCountSchema.optional(),
  /** Oculto do portal público (só o admin vê). */
  hidden: z.boolean().optional(),
  /** Identidade visual (cores claro/escuro e logo); nulo volta ao visual padrão. */
  branding: tournamentBrandingSchema.nullable().optional(),
})

const categoryFieldsSchema = z.object({
  name: z.string().trim().min(1),
  discipline: z.enum(['MS', 'WS', 'MD', 'WD', 'XD']),
  maxEntries: z.number().int().min(2).nullable().optional(),
  seedCount: z.number().int().min(0).max(32).optional(),
  drawType: z.enum(DRAW_FORMATS).optional(),
  scoring: scoringRuleSchema.optional(),
  roundScoring: roundScoringSchema.nullable().optional(),
  drawConfig: categoryDrawConfigSchema.nullable().optional(),
  courts: categoryCourtsSchema.optional(),
})
const reorderCategoriesSchema = z.object({ categoryIds: z.array(z.string().trim().min(1)).min(1).max(500) })
const categoryOrder = [asc(tournamentCategories.sortOrder), asc(tournamentCategories.createdAt), asc(tournamentCategories.id)]

const createCategorySchema = categoryFieldsSchema
// A disciplina não muda: as inscrições dependem dela.
const updateCategorySchema = categoryFieldsSchema.omit({ discipline: true }).extend({ qualifierSlots: qualifierSlotsSchema.nullable() }).partial().strict()
  .refine((v) => Object.keys(v).length > 0, { message: 'Informe ao menos um campo.' })
const categoryParamsSchema = z.object({ categoryId: z.string().trim().min(1) })
const tiebreakBodySchema = z.object({ tiebreak: tiebreakRuleSchema }).strict()
const TIEBREAK_DRAW_TYPES = ['round_robin', 'group_then_elimination'] as const
const tournamentParamsSchema = z.object({ id: z.string().trim().min(1) })

/** Campos do corpo da categoria no formato das colunas (`scoring` vira as três colunas da regra). */
function categoryColumns<T extends { scoring?: ScoringRule | undefined }>({ scoring, ...rest }: T) {
  return { ...rest, ...(scoring ? { pointsPerSet: scoring.pointsPerSet, setPointCap: scoring.setPointCap, setsToWin: scoring.setsToWin } : {}) }
}

export async function tournamentsRoutes(app: FastifyInstance) {
  await app.register(imagesRoutes)
  // Lista paginada do tenant padrão. `public=true` esconde rascunhos (portal público); `status` filtra por situação.
  app.get('/tournaments', async (request) => {
    const query = listTournamentsQuerySchema.parse(request.query)
    const tenantId = requestTenantId(request)
    const tenantFilter = query.children === 'true'
      ? inArray(tournaments.tenantId, [tenantId, ...(await acceptedChildTenantIds(tenantId))])
      : eq(tournaments.tenantId, tenantId)
    const where = and(
      tenantFilter,
      isNull(tournaments.deletedAt),
      // Oculto: só o admin vê.
      isAdminRequest(request) ? undefined : eq(tournaments.hidden, false),
      query.public === 'true' ? ne(tournaments.status, 'draft') : undefined,
      query.status ? eq(tournaments.status, query.status) : undefined,
    )
    return paginate(
      query,
      (limit, offset) =>
        db.select({ ...getTableColumns(tournaments), tenantSlug: tenants.slug, tenantName: tenants.name })
          .from(tournaments)
          .innerJoin(tenants, eq(tournaments.tenantId, tenants.id))
          .where(where)
          .orderBy(query.sort === 'asc' ? asc(tournaments.startDate) : desc(tournaments.startDate), asc(tournaments.id))
          .limit(limit).offset(offset),
      async () => (await db.select({ total: count() }).from(tournaments).where(where))[0]?.total ?? 0,
    )
  })

  // Deve vir ANTES de /tournaments/:id para nao colidir com o parametro dinamico
  app.get('/tournaments/by-slug/:slug', async (request, reply) => {
    const { slug } = request.params as { slug: string }
    const [t] = await db.select().from(tournaments).where(and(eq(tournaments.slug, slug), eq(tournaments.tenantId, requestTenantId(request)), isNull(tournaments.deletedAt)))
    if (!t || (t.hidden && !isAdminRequest(request))) return reply.status(404).send({ error: 'Tournament not found' })
    // Parâmetros internos da agenda automática: não vão para a resposta pública.
    const publicTournament = { ...t, lastScheduleParams: undefined }
    return publicTournament
  })

  /**
   * Retorna dados agregados para a pagina publica do torneio.
   * Uma unica chamada substitui: GET /tournaments/:id + GET /tournaments/:id/categories
   * + N chamadas de registrations + N chamadas de draws/matches.
   */
  app.get('/tournaments/:id/public-summary', async (request, reply) => {
    const { id } = request.params as { id: string }
    const [tournament] = await db.select().from(tournaments).where(and(eq(tournaments.id, id), isNull(tournaments.deletedAt)))
    if (!tournament) return reply.status(404).send({ error: 'Tournament not found' })
    const publicTournament = { ...tournament, lastScheduleParams: undefined }

    const cats = await db.select().from(tournamentCategories)
      .where(and(eq(tournamentCategories.tournamentId, id), isNull(tournamentCategories.deletedAt)))
      .orderBy(...categoryOrder)

    let totalAthletes = 0
    let totalMatches = 0
    let completedMatches = 0

    // Três consultas para o torneio inteiro, só com as colunas usadas: o loop por categoria
    // (inscrições, chaves e partidas completas) era o maior consumo de transferência do banco.
    const catIds = cats.map((c) => c.id)
    // Recusadas não competem: não entram nas contagens públicas. Vaga sem atleta nem dupla não é inscrição.
    const regRows = catIds.length
      ? await db.select({
          categoryId: tournamentRegistrations.categoryId,
          athleteId: tournamentRegistrations.athleteId,
          pairAthlete1Id: pairs.athlete1Id,
          pairAthlete2Id: pairs.athlete2Id,
        }).from(tournamentRegistrations)
          .leftJoin(pairs, eq(pairs.id, tournamentRegistrations.pairId))
          .where(and(
            inArray(tournamentRegistrations.categoryId, catIds),
            ne(tournamentRegistrations.status, 'rejected'),
            isNull(tournamentRegistrations.deletedAt),
            or(isNotNull(tournamentRegistrations.athleteId), isNotNull(tournamentRegistrations.pairId)),
          ))
      : []
    const regsByCategory = new Map<string, { count: number; athleteIds: Set<string> }>()
    for (const r of regRows) {
      const entry = regsByCategory.get(r.categoryId) ?? { count: 0, athleteIds: new Set<string>() }
      entry.count += 1
      const athleteId = r.athleteId ?? r.pairAthlete1Id
      if (athleteId) entry.athleteIds.add(athleteId)
      if (r.pairAthlete2Id) entry.athleteIds.add(r.pairAthlete2Id)
      regsByCategory.set(r.categoryId, entry)
    }

    const drawRows = catIds.length
      ? await db.select({ id: draws.id, categoryId: draws.categoryId, published: draws.published })
          .from(draws).where(inArray(draws.categoryId, catIds)).orderBy(asc(draws.createdAt), asc(draws.id))
      : []
    const firstDrawByCategory = new Map<string, { id: string; published: boolean }>()
    for (const d of drawRows) if (!firstDrawByCategory.has(d.categoryId)) firstDrawByCategory.set(d.categoryId, d)

    const drawIds = [...firstDrawByCategory.values()].map((d) => d.id)
    const matchRows = drawIds.length
      ? await db.select({
          drawId: matches.drawId,
          total: count(),
          completed: sql<number>`count(*) filter (where ${matches.status} in ('completed', 'walkover', 'retired'))`.mapWith(Number),
        }).from(matches).where(inArray(matches.drawId, drawIds)).groupBy(matches.drawId)
      : []
    const matchCountByDraw = new Map(matchRows.map((m) => [m.drawId, m]))

    const categorySummaries = cats.map((cat) => {
      const regs = regsByCategory.get(cat.id)
      const draw = firstDrawByCategory.get(cat.id)
      const matchCounts = draw ? matchCountByDraw.get(draw.id) : undefined
      const athleteCount = regs?.athleteIds.size ?? 0
      const catMatches = matchCounts?.total ?? 0
      const catCompleted = matchCounts?.completed ?? 0

      totalAthletes += athleteCount
      totalMatches += catMatches
      completedMatches += catCompleted

      return {
        id: cat.id,
        name: cat.name,
        discipline: cat.discipline,
        drawType: cat.drawType,
        registrationCount: regs?.count ?? 0,
        athleteCount,
        matchCount: catMatches,
        completedMatchCount: catCompleted,
        hasPublishedDraw: draw?.published ?? false,
      }
    })

    return {
      tournament: publicTournament,
      categories: categorySummaries,
      stats: {
        totalCategories: cats.length,
        totalAthletes,
        totalMatches,
        completedMatches,
      },
    }
  })

  app.get('/tournaments/:id', async (request, reply) => {
    const { id } = request.params as { id: string }
    const [t] = await db.select().from(tournaments).where(and(eq(tournaments.id, id), isNull(tournaments.deletedAt)))
    if (!t) return reply.status(404).send({ error: 'Tournament not found' })
    // Parâmetros internos da agenda automática: não vão para a resposta pública.
    const publicTournament = { ...t, lastScheduleParams: undefined }
    return publicTournament
  })

  app.get('/tournaments/:id/categories', async (request) => {
    const { id } = request.params as { id: string }
    // Ordem do admin e, no empate, a de criação: sem ORDER BY o Postgres devolve em ordem variável, e o admin abre na primeira categoria.
    return db.select().from(tournamentCategories).where(and(eq(tournamentCategories.tournamentId, id), isNull(tournamentCategories.deletedAt)))
      .orderBy(...categoryOrder)
  })

  // Reordena as categorias do torneio (o admin arrasta as classes da grade): a lista cita cada categoria ativa uma vez.
  app.put('/tournaments/:id/categories/order', async (request, reply) => {
    const { id } = request.params as { id: string }
    const { categoryIds } = reorderCategoriesSchema.parse(request.body)
    const result = await db.transaction(async (tx) => {
      const [t] = await tx.select({ id: tournaments.id }).from(tournaments)
        .where(and(eq(tournaments.id, id), eq(tournaments.tenantId, requestTenantId(request)), isNull(tournaments.deletedAt)))
      if (!t) return { status: 404 as const, body: { error: 'Torneio não encontrado.', code: 'TOURNAMENT_NOT_FOUND' } }
      const active = await tx.select({ id: tournamentCategories.id }).from(tournamentCategories)
        .where(and(eq(tournamentCategories.tournamentId, id), isNull(tournamentCategories.deletedAt))).for('update')
      if (!isCompleteCategoryOrder(active.map((c) => c.id), categoryIds)) {
        return { status: 400 as const, body: { error: 'A nova ordem precisa citar cada categoria do torneio uma vez.', code: 'INVALID_CATEGORY_ORDER' } }
      }
      for (const [sortOrder, categoryId] of categoryIds.entries()) {
        await tx.update(tournamentCategories).set({ sortOrder, updatedAt: new Date() }).where(eq(tournamentCategories.id, categoryId))
      }
      return { status: 204 as const, body: null }
    })
    return result.status === 204 ? reply.status(204).send() : reply.status(result.status).send(result.body)
  })

  // Vagas de outra categoria do torneio: colocado de origem, estado e quem ocupa. Vaga aberta não tem nome.
  app.get('/tournaments/:id/qualifier-slots', async (request, reply) => {
    const { id } = tournamentParamsSchema.parse(request.params)
    const [t] = await db.select({ id: tournaments.id }).from(tournaments)
      .where(and(eq(tournaments.id, id), eq(tournaments.tenantId, requestTenantId(request)), isNull(tournaments.deletedAt)))
    if (!t) return reply.status(404).send({ error: 'Torneio não encontrado.', code: 'TOURNAMENT_NOT_FOUND' })

    const destination = alias(tournamentCategories, 'destination')
    const source = alias(tournamentCategories, 'source')
    const rows = await db.select({
      registrationId: tournamentRegistrations.id,
      categoryId: tournamentRegistrations.categoryId,
      sourceCategoryId: source.id,
      sourceCategoryName: source.name,
      placement: tournamentRegistrations.qualifierPlacement,
      status: tournamentRegistrations.status,
      athleteId: tournamentRegistrations.athleteId,
      pairId: tournamentRegistrations.pairId,
      notes: tournamentRegistrations.notes,
    }).from(tournamentRegistrations)
      .innerJoin(destination, eq(destination.id, tournamentRegistrations.categoryId))
      .innerJoin(source, eq(source.id, destination.qualifierSourceCategoryId))
      .where(and(
        eq(destination.tournamentId, id),
        isNull(destination.deletedAt),
        isNull(tournamentRegistrations.deletedAt),
        isNotNull(tournamentRegistrations.qualifierPlacement),
      ))
      .orderBy(asc(tournamentRegistrations.categoryId), asc(tournamentRegistrations.qualifierPlacement), asc(tournamentRegistrations.id))

    const labels = await qualifierLabels(db, rows.map((r) => r.registrationId))
    const filled = rows.filter((r) => r.athleteId !== null || r.pairId !== null).map((r) => r.registrationId)
    const regById = new Map((filled.length ? await selectRegistrations(inArray(tournamentRegistrations.id, filled)) : []).map((r) => [r.id, r]))
    const athleteIds = [...new Set([...regById.values()].flatMap((r) => [r.athleteId, r.athlete2Id].filter((x): x is string => x !== null)))]
    const athleteRows = athleteIds.length ? await db.select({ id: athletes.id, name: athletes.name }).from(athletes).where(inArray(athletes.id, athleteIds)) : []
    const nameById = new Map(athleteRows.map((a) => [a.id, a.name]))

    const slots = []
    for (const row of rows) {
      if (row.placement === null) continue
      const reg = regById.get(row.registrationId)
      const state = reg ? 'filled' : row.status === 'rejected' ? 'void' : 'open'
      slots.push({
        registrationId: row.registrationId,
        categoryId: row.categoryId,
        sourceCategoryId: row.sourceCategoryId,
        sourceCategoryName: row.sourceCategoryName,
        placement: row.placement,
        label: labels.get(row.registrationId) ?? '',
        state,
        participantName: reg ? [reg.athleteId, reg.athlete2Id].filter((x): x is string => x !== null).map((x) => nameById.get(x) ?? '—').join(' / ') : null,
        notes: row.notes,
      })
    }
    return slots
  })

  app.post('/tournaments', async (request, reply) => {
    const body = createTournamentSchema.parse(request.body)
    const tenantId = requestTenantId(request)
    try {
      const [t] = await db.insert(tournaments).values({ id: randomUUID(), status: 'draft', tenantId, ...body }).returning()
      return reply.status(201).send(t)
    } catch (err) {
      // Índice único do slug (entre torneios não excluídos).
      const code = (err as { code?: string; cause?: { code?: string } }).code ?? (err as { cause?: { code?: string } }).cause?.code
      if (code === '23505') {
        return reply.status(409).send({ error: 'Já existe um torneio com esse endereço (slug). Escolha outro.', code: 'SLUG_TAKEN' })
      }
      throw err
    }
  })

  app.post('/tournaments/:id/categories', async (request, reply) => {
    const { id } = request.params as { id: string }
    const body = createCategorySchema.parse(request.body)
    const [t] = await db.select({ status: tournaments.status }).from(tournaments).where(and(eq(tournaments.id, id), isNull(tournaments.deletedAt)))
    if (!t) return reply.status(404).send({ error: 'Torneio não encontrado.', code: 'TOURNAMENT_NOT_FOUND' })
    // Categoria nova entra no fim da ordem do torneio.
    const [last] = await db.select({ sortOrder: tournamentCategories.sortOrder }).from(tournamentCategories)
      .where(and(eq(tournamentCategories.tournamentId, id), isNull(tournamentCategories.deletedAt)))
      .orderBy(desc(tournamentCategories.sortOrder)).limit(1)
    const [cat] = await db.insert(tournamentCategories).values({ id: randomUUID(), tournamentId: id, sortOrder: (last?.sortOrder ?? -1) + 1, ...categoryColumns(body) }).returning()
    return reply.status(201).send(cat)
  })

  // Edita a categoria. Formato só sem chave; pontuação só sem resultado nem partida ao vivo (domain/category-config.ts).
  // Vagas de outra categoria: só no destino de eliminatória simples e sem chave. Trocar a origem refaz as vagas.
  app.patch('/tournaments/categories/:categoryId', async (request, reply) => {
    const { categoryId } = categoryParamsSchema.parse(request.params)
    const body = updateCategorySchema.parse(request.body)
    const { qualifierSlots, ...fields } = body
    const result = await db.transaction(async (tx) => {
      // Trava as origens (a atual e a nova) antes da categoria editada, na ordem por id de syncQualifierSlots.
      // Sem isso, um resultado na origem e este PATCH podem travar as mesmas linhas em ordem trocada (deadlock).
      if (qualifierSlots !== undefined) {
        const [current] = await tx.select({ sourceId: tournamentCategories.qualifierSourceCategoryId }).from(tournamentCategories)
          .where(eq(tournamentCategories.id, categoryId))
        const sourceIds = [...new Set([current?.sourceId, qualifierSlots?.sourceCategoryId].filter((x): x is string => Boolean(x)))]
        if (sourceIds.length) {
          await tx.select({ id: tournamentCategories.id }).from(tournamentCategories)
            .where(inArray(tournamentCategories.id, sourceIds)).orderBy(asc(tournamentCategories.id)).for('update')
        }
      }
      const loaded = await loadCategoryState(tx, categoryId)
      if (!loaded.ok) return loaded.failure
      const { cat, state } = loaded
      const scoringChanged = fields.scoring !== undefined && (
        fields.scoring.pointsPerSet !== cat.pointsPerSet || fields.scoring.setPointCap !== cat.setPointCap || fields.scoring.setsToWin !== cat.setsToWin)
      const roundScoringChanged = fields.roundScoring !== undefined && JSON.stringify(fields.roundScoring ?? null) !== JSON.stringify(cat.roundScoring ?? null)
      const drawTypeChanged = fields.drawType !== undefined && fields.drawType !== cat.drawType
      const block = categoryChangeBlock(state, {
        drawType: drawTypeChanged,
        ...(fields.drawType !== undefined ? { newDrawType: fields.drawType } : {}),
        scoring: scoringChanged || roundScoringChanged,
        ...(fields.maxEntries !== undefined ? { maxEntries: fields.maxEntries } : {}),
      })
      if (block) return { status: 409 as const, body: block }

      const sourceChanged = qualifierSlots !== undefined && (qualifierSlots?.sourceCategoryId ?? null) !== cat.qualifierSourceCategoryId
      const countChanged = qualifierSlots !== undefined && (qualifierSlots?.count ?? null) !== cat.qualifierSlotCount
      const configChanged = sourceChanged || countChanged
      const newDrawType = fields.drawType ?? cat.drawType
      const hasSlotsAfter = qualifierSlots !== undefined ? qualifierSlots !== null : cat.qualifierSourceCategoryId !== null
      if (hasSlotsAfter && newDrawType !== 'single_elimination') {
        return { status: 422 as const, body: { error: 'Vagas de outra categoria só valem para eliminatória simples.', code: 'QUALIFIER_SLOTS_FORMAT' } }
      }
      if (configChanged && qualifierSlots === null && state.hasDraw) {
        return { status: 409 as const, body: { error: 'A categoria já tem chave sorteada e não pode perder as vagas de outra categoria.', code: 'CATEGORY_HAS_DRAW' } }
      }
      if (configChanged && qualifierSlots) {
        const siblings = await tx.select().from(tournamentCategories).where(eq(tournamentCategories.tournamentId, cat.tournamentId))
        const byId = new Map(siblings.map((c) => [c.id, c]))
        const ref = (c: typeof cat): CategoryRef => ({
          id: c.id, tournamentId: c.tournamentId, discipline: c.discipline, drawType: c.drawType, deleted: c.deletedAt !== null,
        })
        const source = byId.get(qualifierSlots.sourceCategoryId)
        const invalid = validateQualifierConfig({
          destination: { ...ref(cat), drawType: newDrawType },
          source: source ? ref(source) : null,
          count: qualifierSlots.count,
          sourceOf: (id) => byId.get(id)?.qualifierSourceCategoryId ?? null,
          hasDraw: state.hasDraw,
        })
        if (invalid) return { status: invalid.status, body: { error: invalid.error, code: invalid.code } }
      }

      if (configChanged) {
        const existing = await tx.select({ id: tournamentRegistrations.id, placement: tournamentRegistrations.qualifierPlacement })
          .from(tournamentRegistrations)
          .where(and(eq(tournamentRegistrations.categoryId, categoryId), isNull(tournamentRegistrations.deletedAt), isNotNull(tournamentRegistrations.qualifierPlacement)))
        // Origem trocada ou removida: todas as vagas saem e as novas entram. Só a contagem: cria as que faltam e tira as que passam.
        const { create, remove } = diffQualifierPlacements(sourceChanged ? [] : existing.flatMap((r) => (r.placement === null ? [] : [r.placement])), qualifierSlots?.count ?? 0)
        const gone = sourceChanged ? existing : existing.filter((r) => r.placement !== null && remove.includes(r.placement))
        if (gone.length) {
          await tx.update(tournamentRegistrations).set({ deletedAt: new Date(), updatedAt: new Date() })
            .where(inArray(tournamentRegistrations.id, gone.map((r) => r.id)))
        }
        if (create.length) {
          await tx.insert(tournamentRegistrations).values(create.map((placement) => ({
            id: randomUUID(), categoryId, qualifierPlacement: placement, status: 'approved' as const, athleteId: null, pairId: null, seed: null,
          })))
        }
      }

      const [updated] = await tx.update(tournamentCategories)
        .set({
          ...categoryColumns(fields),
          ...(configChanged ? { qualifierSourceCategoryId: qualifierSlots?.sourceCategoryId ?? null, qualifierSlotCount: qualifierSlots?.count ?? null } : {}),
          updatedAt: new Date(),
        })
        .where(eq(tournamentCategories.id, categoryId)).returning()
      if (configChanged && qualifierSlots) await syncQualifierSlots(tx, qualifierSlots.sourceCategoryId)
      return { status: 200 as const, body: updated }
    })
    return reply.status(result.status).send(result.body)
  })

  // Critério de desempate (todos contra todos e grupos): troca na categoria e ressorteia a eliminatória ainda não jogada.
  app.put('/tournaments/categories/:categoryId/tiebreak', async (request, reply) => {
    const { categoryId } = categoryParamsSchema.parse(request.params)
    const { tiebreak } = tiebreakBodySchema.parse(request.body)
    const result = await db.transaction(async (tx) => {
      const [cat] = await tx.select({ tournamentId: tournamentCategories.tournamentId, drawType: tournamentCategories.drawType })
        .from(tournamentCategories).where(and(eq(tournamentCategories.id, categoryId), isNull(tournamentCategories.deletedAt)))
      if (!cat) return { status: 404 as const, body: { error: 'Categoria não encontrada.', code: 'CATEGORY_NOT_FOUND' } }
      const [t] = await tx.select({ status: tournaments.status }).from(tournaments).where(and(eq(tournaments.id, cat.tournamentId), isNull(tournaments.deletedAt)))
      if (!t || isTournamentLocked(t.status)) return { status: 409 as const, body: { error: TOURNAMENT_LOCKED_MESSAGE, code: 'TOURNAMENT_LOCKED' } }
      if (!(TIEBREAK_DRAW_TYPES as readonly string[]).includes(cat.drawType)) {
        return { status: 422 as const, body: { error: 'O desempate só vale para todos contra todos e grupos + eliminatória.', code: 'TIEBREAK_NOT_APPLICABLE' } }
      }
      return { status: 200 as const, body: { tiebreak, categories: [await applyTiebreak(tx, categoryId, tiebreak)] } }
    })
    return reply.status(result.status).send(result.body)
  })

  // O mesmo para o campeonato inteiro: aplica em todas as categorias de todos contra todos e de grupos.
  app.put('/tournaments/:id/tiebreak', async (request, reply) => {
    const { id } = tournamentParamsSchema.parse(request.params)
    const { tiebreak } = tiebreakBodySchema.parse(request.body)
    const result = await db.transaction(async (tx) => {
      const [t] = await tx.select({ status: tournaments.status }).from(tournaments).where(and(eq(tournaments.id, id), isNull(tournaments.deletedAt)))
      if (!t) return { status: 404 as const, body: { error: 'Torneio não encontrado.', code: 'TOURNAMENT_NOT_FOUND' } }
      if (isTournamentLocked(t.status)) return { status: 409 as const, body: { error: TOURNAMENT_LOCKED_MESSAGE, code: 'TOURNAMENT_LOCKED' } }
      const cats = await tx.select({ id: tournamentCategories.id }).from(tournamentCategories)
        .where(and(eq(tournamentCategories.tournamentId, id), isNull(tournamentCategories.deletedAt), inArray(tournamentCategories.drawType, [...TIEBREAK_DRAW_TYPES])))
        .orderBy(asc(tournamentCategories.id))
      const categories = []
      for (const c of cats) categories.push(await applyTiebreak(tx, c.id, tiebreak))
      return { status: 200 as const, body: { tiebreak, categories } }
    })
    return reply.status(result.status).send(result.body)
  })

  // Exclui (soft delete) a categoria sem chave e sem inscrições ativas. Suas vagas de outra categoria saem junto.
  app.delete('/tournaments/categories/:categoryId', async (request, reply) => {
    const { categoryId } = categoryParamsSchema.parse(request.params)
    const result = await db.transaction(async (tx) => {
      const loaded = await loadCategoryState(tx, categoryId)
      if (!loaded.ok) return loaded.failure
      const block = categoryChangeBlock(loaded.state, { delete: true })
      if (block) return { status: 409 as const, body: block }
      await tx.update(tournamentCategories).set({ deletedAt: new Date(), updatedAt: new Date() }).where(eq(tournamentCategories.id, categoryId))
      await tx.update(tournamentRegistrations).set({ deletedAt: new Date(), updatedAt: new Date() })
        .where(and(eq(tournamentRegistrations.categoryId, categoryId), isNotNull(tournamentRegistrations.qualifierPlacement), isNull(tournamentRegistrations.deletedAt)))
      return { status: 204 as const, body: null }
    })
    return result.status === 204 ? reply.status(204).send() : reply.status(result.status).send(result.body)
  })

  app.put('/tournaments/:id', async (request, reply) => {
    const { id } = request.params as { id: string }
    const body = createTournamentSchema.partial().parse(request.body)
    // O logo precisa existir (e ser do mesmo perfil): senão a tela mostraria uma imagem quebrada.
    const logoImageId = body.branding?.logoImageId
    if (logoImageId) {
      const [image] = await db.select({ tenantId: images.tenantId }).from(images).where(eq(images.id, logoImageId))
      if (!image || image.tenantId !== requestTenantId(request)) {
        return reply.status(422).send({ error: 'A imagem do logo não existe. Envie o logo de novo.', code: 'IMAGE_NOT_FOUND' })
      }
    }
    // Oficial -> amistoso depois de distribuir pontos deixaria os rankings com pontos de um torneio que não pontua.
    if (body.kind === 'friendly') {
      const [current] = await db.select({ pointsAwarded: tournaments.pointsAwarded }).from(tournaments).where(and(eq(tournaments.id, id), isNull(tournaments.deletedAt)))
      if (current?.pointsAwarded) {
        return reply.status(409).send({ error: 'Os pontos deste torneio já foram distribuídos. Reabra o torneio para tirá-los antes de torná-lo amistoso.', code: 'POINTS_ALREADY_AWARDED' })
      }
    }
    // Menos quadras do que uma já ocupada deixaria a partida chamada fora do painel.
    if (body.courtCount !== undefined) {
      const state = await loadCourtsState(db, id, false)
      const inUse = state.matches.filter(holdsCourt).map((m) => m.courtNumber as number)
      const highest = Math.max(0, ...inUse)
      if (highest > 0 && (body.courtCount === null || body.courtCount < highest)) {
        return reply.status(409).send({ error: `A quadra ${highest} está ocupada. Encerre ou desfaça a chamada antes de reduzir as quadras.`, code: 'COURTS_IN_USE', details: { courtNumber: highest } })
      }
    }
    const [t] = await db.update(tournaments).set({ ...body, updatedAt: new Date() }).where(and(eq(tournaments.id, id), isNull(tournaments.deletedAt))).returning()
    if (!t) return reply.status(404).send({ error: 'Tournament not found' })
    // Tipo, nível ou data de torneio encerrado mudam o que entra no ranking dos perfis pai.
    if (t.status === 'completed' && (body.kind !== undefined || body.level !== undefined || body.startDate !== undefined)) {
      refreshParentRankings(request, t.tenantId)
    }
    return t
  })

  // Pontos de restauração, cópia e importação (admin: o guard exige modo admin nas escritas e em GET .../snapshots).
  const send = <T,>(reply: import('fastify').FastifyReply, outcome: CopyOutcome<T>, status = 200) =>
    outcome.ok ? reply.status(status).send(outcome.value) : reply.status(outcome.status).send({ error: outcome.error, code: outcome.code })

  app.get('/tournaments/:id/snapshots', async (request) => {
    const { id } = request.params as { id: string }
    return { data: await listSnapshots(db, id) }
  })

  app.post('/tournaments/:id/snapshots', async (request, reply) => {
    const { id } = request.params as { id: string }
    const body = z.object({ label: z.string().trim().max(120).optional() }).parse(request.body ?? {})
    return send(reply, await db.transaction((tx) => createSnapshot(tx, id, body.label)), 201)
  })

  app.delete('/tournaments/:id/snapshots/:snapshotId', async (request, reply) => {
    const { id, snapshotId } = request.params as { id: string; snapshotId: string }
    const outcome = await db.transaction((tx) => deleteSnapshot(tx, id, snapshotId))
    return outcome.ok ? reply.status(204).send() : send(reply, outcome)
  })

  app.post('/tournaments/:id/snapshots/:snapshotId/restore', async (request, reply) => {
    const { id, snapshotId } = request.params as { id: string; snapshotId: string }
    return send(reply, await db.transaction((tx) => restoreSnapshot(tx, id, snapshotId)))
  })

  // Cópia independente (oculta do público) para testar sorteios e mudanças sem tocar no original.
  app.post('/tournaments/:id/duplicate', async (request, reply) => {
    const { id } = request.params as { id: string }
    const body = z.object({ name: z.string().trim().min(1).max(160).optional() }).parse(request.body ?? {})
    return send(reply, await db.transaction((tx) => duplicateTournament(tx, id, body.name)), 201)
  })

  // Traz para este torneio o conteúdo de outro (em geral uma cópia testada); o estado atual vira ponto de restauração.
  app.post('/tournaments/:id/import-from', async (request, reply) => {
    const { id } = request.params as { id: string }
    const body = z.object({ sourceTournamentId: z.string().min(1) }).parse(request.body)
    return send(reply, await db.transaction((tx) => importFromTournament(tx, id, body.sourceTournamentId)))
  })

  // Transições simples do ciclo de vida. Encerrar e reabrir têm endpoints próprios (finalize/reopen).
  app.post('/tournaments/:id/transition', async (request, reply) => {
    const { id } = request.params as { id: string }
    const { to } = tournamentTransitionBodySchema.parse(request.body)
    const [tournament] = await db.select().from(tournaments).where(and(eq(tournaments.id, id), isNull(tournaments.deletedAt)))
    if (!tournament) return reply.status(404).send({ error: 'Tournament not found' })

    if (!canTransitionTournament(tournament.status, to)) {
      return reply.status(409).send({
        error: `Transição inválida: ${tournament.status} → ${to}.`,
        code: 'INVALID_TOURNAMENT_TRANSITION',
        details: { from: tournament.status, to, allowed: TOURNAMENT_TRANSITIONS[tournament.status] },
      })
    }
    const dedicated = dedicatedTransitionEndpoint(tournament.status, to)
    if (dedicated) {
      return reply.status(409).send({
        error: `Use POST /tournaments/${id}/${dedicated} para esta transição.`,
        code: 'USE_DEDICATED_ENDPOINT',
        details: { endpoint: dedicated },
      })
    }
    // Volta de status: recusa o que perderia dados. Leitura fora da transação; o compare-and-set abaixo cobre a corrida de status.
    // Voltar para rascunho com inscrições é permitido: o admin segue inscrevendo antes de publicar.
    if (tournament.status === 'in_progress' && isTournamentRevert(tournament.status, to)) {
      const categoryIds = db.select({ id: tournamentCategories.id }).from(tournamentCategories).where(eq(tournamentCategories.tournamentId, id))
      {
        const [{ total }] = await db.select({ total: count() }).from(draws).where(inArray(draws.categoryId, categoryIds))
        if (total > 0) {
          return reply.status(409).send({ error: 'Apague as chaves geradas antes de voltar para inscrições encerradas.', code: 'DRAWS_EXIST', details: { draws: total } })
        }
      }
    }

    // Compare-and-set: só atualiza se o status ainda for o lido acima
    const [updated] = await db.update(tournaments)
      .set({ status: to, updatedAt: new Date() })
      .where(and(eq(tournaments.id, id), eq(tournaments.status, tournament.status)))
      .returning()
    if (!updated) {
      return reply.status(409).send({ error: 'O status do torneio mudou durante a operação. Recarregue e tente novamente.', code: 'TOURNAMENT_STATUS_CHANGED' })
    }
    return updated
  })

  app.post('/tournaments/:id/finalize', async (request, reply) => {
    const { id } = request.params as { id: string }
    const [tournament] = await db.select().from(tournaments).where(and(eq(tournaments.id, id), isNull(tournaments.deletedAt)))
    if (!tournament) return reply.status(404).send({ error: 'Tournament not found' })
    if (!canTransitionTournament(tournament.status, 'completed')) {
      return reply.status(409).send({
        error: `Só torneios em andamento podem ser encerrados (status atual: ${tournament.status}).`,
        code: 'INVALID_TOURNAMENT_TRANSITION',
      })
    }
    const categories = await db.select().from(tournamentCategories).where(and(eq(tournamentCategories.tournamentId, id), isNull(tournamentCategories.deletedAt)))
    if (!categories.length) return reply.status(400).send({ error: 'O torneio não tem categorias.', code: 'NO_CATEGORIES' })
    const incomplete: string[] = []
    for (const cat of categories) {
      const drawList = await db.select().from(draws).where(eq(draws.categoryId, cat.id))
      if (!drawList.length) { incomplete.push(`${cat.name}: chave nao gerada`); continue }
      const allMatches = await db.select().from(matches).where(eq(matches.drawId, drawList[0].id))
      // O reset da grande final só existe se quem veio dos perdedores vencer: vazio, não é pendência.
      const pending = allMatches.filter((m) => !['completed', 'walkover', 'retired', 'cancelled'].includes(m.status) && !(m.stage === 'grand_final_reset' && m.registration1Id === null))
      if (pending.length > 0) incomplete.push(`${cat.name}: ${pending.length} partida(s) pendente(s)`)
      else if (!isDrawFinished(cat.drawType, allMatches, drawList[0].config)) {
        incomplete.push(`${cat.name}: ${cat.drawType === 'swiss' ? 'faltam rodadas do suíço' : cat.drawType === 'double_elimination' ? 'a grande final ainda não foi jogada' : 'eliminatória ainda não gerada'}`)
      }
    }
    if (incomplete.length > 0) {
      return reply.status(400).send({
        error: 'Não é possível encerrar: existem chaves incompletas.',
        code: 'INCOMPLETE_DRAWS',
        details: { incomplete },
      })
    }
    const report: {
      categoryId: string; categoryName: string; discipline: string
      podium: { placement: number; medal: string; athleteId: string; athleteName: string; athlete2Id: string | null; athlete2Name: string | null }[]
    }[] = []
    const allPlacements = new Map<string, number>()
    for (const cat of categories) {
      const drawList = await db.select().from(draws).where(eq(draws.categoryId, cat.id))
      const allMatches = await db.select().from(matches).where(eq(matches.drawId, drawList[0].id))
      const setsByMatchId = new Map<string, { score1: number; score2: number }[]>()
      for (const match of allMatches) {
        if (match.registration1Id === null && match.registration2Id === null) continue
        setsByMatchId.set(match.id, await db.select().from(matchResults).where(eq(matchResults.matchId, match.id)))
      }
      const placementByReg = computeDrawPlacements(cat.drawType, allMatches, setsByMatchId, cat.drawConfig?.tiebreak)
      for (const [regId, placement] of placementByReg) allPlacements.set(regId, placement)
      const top4 = [...placementByReg.entries()].sort((a, b) => a[1] - b[1]).slice(0, 4)
      if (!top4.length) continue
      const regIds = top4.map(([regId]) => regId)
      const regs = await selectRegistrations(inArray(tournamentRegistrations.id, regIds), { includeDeleted: true })
      const athleteIds = [...new Set(regs.flatMap((r) => [r.athleteId, r.athlete2Id].filter(Boolean) as string[]))]
      const athleteRows = athleteIds.length ? await db.select().from(athletes).where(inArray(athletes.id, athleteIds)) : []
      const athleteMap = new Map(athleteRows.map((a) => [a.id, a.name]))
      const medals = ['🥇', '🥈', '🥉', '4º']
      const podium = top4.map(([regId, placement]) => {
        const reg = regs.find((r) => r.id === regId)
        return {
          placement, medal: medals[placement - 1] ?? `${placement}º`,
          athleteId: reg?.athleteId ?? '',
          athleteName: reg ? (athleteMap.get(reg.athleteId) ?? '—') : '—',
          athlete2Id: reg?.athlete2Id ?? null,
          athlete2Name: reg?.athlete2Id ? (athleteMap.get(reg.athlete2Id) ?? null) : null,
        }
      })
      report.push({ categoryId: cat.id, categoryName: cat.name, discipline: cat.discipline, podium })
    }
    // Colocação de todas as inscrições que têm uma, gravada junto com o status.
    const regIdsByPlacement = new Map<number, string[]>()
    for (const [regId, placement] of allPlacements) {
      regIdsByPlacement.set(placement, [...(regIdsByPlacement.get(placement) ?? []), regId])
    }
    await db.transaction(async (tx) => {
      for (const [placement, regIds] of regIdsByPlacement) {
        await tx.update(tournamentRegistrations)
          .set({ finalPlacement: placement })
          .where(inArray(tournamentRegistrations.id, regIds))
      }
      await tx.update(tournaments).set({ status: 'completed', updatedAt: new Date() }).where(eq(tournaments.id, id))
    })
    if (tournament.kind === 'official') refreshParentRankings(request, tournament.tenantId)
    return { message: 'Torneio encerrado com sucesso.', report }
  })

  app.post('/tournaments/:id/reopen', async (request, reply) => {
    const { id } = request.params as { id: string }
    const [tournament] = await db.select().from(tournaments).where(and(eq(tournaments.id, id), isNull(tournaments.deletedAt)))
    if (!tournament) return reply.status(404).send({ error: 'Tournament not found' })
    if (tournament.status !== 'completed') {
      return reply.status(409).send({ error: 'Only completed tournaments can be reopened', code: 'INVALID_TOURNAMENT_TRANSITION' })
    }
    // O status e `pointsAwarded` voltam primeiro: rankings `autoInclude` só contam torneios com pontos distribuídos.
    // Os resultados podem mudar: a colocação gravada no encerramento é zerada. Sem filtro de deletedAt:
    // a remoção de inscrição é soft delete e o update filtra só por categoryId, então inscrições
    // e categorias removidas também são zeradas. A leitura das categorias fica na transação.
    const t = await db.transaction(async (tx) => {
      const categoryIds = (await tx.select({ id: tournamentCategories.id }).from(tournamentCategories)
        .where(eq(tournamentCategories.tournamentId, id))).map((c) => c.id)
      if (categoryIds.length) {
        await tx.update(tournamentRegistrations)
          .set({ finalPlacement: null })
          .where(inArray(tournamentRegistrations.categoryId, categoryIds))
      }
      const [updated] = await tx.update(tournaments)
        .set({ status: 'in_progress', pointsAwarded: false, updatedAt: new Date() })
        .where(eq(tournaments.id, id))
        .returning()
      return updated
    })
    // Os rankings que contavam o torneio são recalculados pelo motor único, com as regras de pontos de cada um.
    if (tournament.pointsAwarded) await revokeTournamentPoints(tournament)
    if (tournament.kind === 'official') refreshParentRankings(request, tournament.tenantId)
    return t
  })

  app.delete('/tournaments/:id', async (request, reply) => {
    const { id } = request.params as { id: string }
    // Lê antes de excluir: depois do soft delete o torneio não aparece mais na consulta.
    const [current] = await db.select({ tenantId: tournaments.tenantId, status: tournaments.status })
      .from(tournaments).where(and(eq(tournaments.id, id), isNull(tournaments.deletedAt)))
    await db.update(tournaments).set({ deletedAt: new Date(), updatedAt: new Date() }).where(and(eq(tournaments.id, id), isNull(tournaments.deletedAt)))
    if (current?.status === 'completed') refreshParentRankings(request, current.tenantId)
    return reply.status(204).send()
  })
}

/** Recalcula os rankings dos perfis pai depois da gravação do filho; falha só vai ao log (o pai tem "Recalcular"). */
// Fora da requisição: o filho não espera o recálculo de todos os rankings dos pais (falha só vai ao log).
function refreshParentRankings(request: FastifyRequest, childTenantId: string): void {
  recalculateParentRankings(childTenantId).catch((err: unknown) => {
    request.log.error({ err }, 'falha ao recalcular rankings dos perfis pai')
  })
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0]

/** Trava a categoria e lê o que decide o que pode mudar nela; erro pronto para a resposta se não pode ser editada. */
async function loadCategoryState(tx: Tx, categoryId: string) {
  const [cat] = await tx.select().from(tournamentCategories)
    .where(and(eq(tournamentCategories.id, categoryId), isNull(tournamentCategories.deletedAt))).for('update')
  if (!cat) return { ok: false as const, failure: { status: 404 as const, body: { error: 'Categoria não encontrada.', code: 'CATEGORY_NOT_FOUND' } } }
  const [t] = await tx.select({ status: tournaments.status }).from(tournaments).where(eq(tournaments.id, cat.tournamentId))
  if (!t || isTournamentLocked(t.status)) return { ok: false as const, failure: { status: 409 as const, body: { error: 'O torneio está encerrado ou cancelado: as categorias não mudam mais.', code: 'TOURNAMENT_LOCKED' } } }
  const drawRows = await tx.select({ id: draws.id }).from(draws).where(eq(draws.categoryId, categoryId))
  const drawIds = drawRows.map((d) => d.id)
  let hasPlayedMatch = false
  if (drawIds.length) {
    const [played] = await tx.select({ id: matches.id }).from(matches)
      .where(and(inArray(matches.drawId, drawIds), eq(matches.status, 'in_progress')))
      .limit(1)
    const [withResult] = await tx.select({ id: matchResults.id }).from(matchResults)
      .innerJoin(matches, eq(matches.id, matchResults.matchId))
      .where(inArray(matches.drawId, drawIds)).limit(1)
    hasPlayedMatch = Boolean(played || withResult)
  }
  // Vagas de outra categoria não são inscrições: não contam em exclusão nem em limite.
  const [regs] = await tx.select({ n: count() }).from(tournamentRegistrations)
    .where(and(eq(tournamentRegistrations.categoryId, categoryId), isNull(tournamentRegistrations.deletedAt), isNull(tournamentRegistrations.qualifierPlacement), ne(tournamentRegistrations.status, 'rejected')))
  const demands = await tx.select({ slots: tournamentCategories.qualifierSlotCount }).from(tournamentCategories)
    .where(and(eq(tournamentCategories.qualifierSourceCategoryId, categoryId), isNull(tournamentCategories.deletedAt)))
  const qualifierDemand = qualifierDemandOf(demands.map((d) => d.slots))
  return {
    ok: true as const,
    cat,
    state: { hasDraw: drawIds.length > 0, hasPlayedMatch, activeRegistrations: Number(regs?.n ?? 0), isQualifierSource: demands.length > 0, qualifierDemand },
  }
}
