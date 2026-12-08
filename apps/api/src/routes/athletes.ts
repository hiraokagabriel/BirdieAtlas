import type { FastifyInstance } from 'fastify'
import { db } from '../db/index.js'
import { athletes, athleteAffiliations, clubs, pairs, rankingEntries, rankings, tournamentRegistrations, tournamentCategories, tournaments } from '../db/schema.js'
import { eq, isNull, isNotNull, and, ilike, or, inArray, asc, desc, count, sql } from 'drizzle-orm'
import { z } from 'zod'
import { randomUUID } from 'crypto'
import { isAthleteCode, paginationQuerySchema } from '@birdie-atlas/validators'
import { selectRegistrations } from '../db/registrations.js'
import { paginate } from '../domain/pagination.js'
import { requestTenantId } from '../middleware/tenant-scope.js'
import { publicAthleteColumns } from '../db/public-columns.js'
import { ACCENTED_CHARS, PLAIN_CHARS, athleteSearchQuerySchema, escapeLike, toSearchPatterns } from '../domain/athlete-search.js'
import { EMPTY_USAGE, bulkAthletesBodySchema, deleteBlocker } from '../domain/athlete-usage.js'
import { applyBulk, loadUsage } from '../services/athlete-admin.js'
import { allocateAthleteCodes } from '../services/athlete-codes.js'
import { optionalBirthYearSchema } from '../domain/birth-year.js'
import { importCandidatesBodySchema, importFromProfileBodySchema } from '../domain/athlete-import.js'
import { AthleteImportError, findImportCandidates, importAthleteFromProfile } from '../services/athlete-import.js'

const updateAthleteSchema = z.object({
  name: z.string().trim().min(1).max(120),
  gender: z.enum(['M', 'F']),
  birthYear: optionalBirthYearSchema(),
  nationality: z.string().trim().min(2).max(3),
  active: z.boolean(),
}).partial()

const createAthleteSchema = z.object({
  name: z.string().min(1),
  gender: z.enum(['M', 'F']),
  birthYear: optionalBirthYearSchema().optional(),
  nationality: z.string().default('BR'),
  photoUrl: z.string().url().optional(),
})

// Schema para cada linha do CSV já parseada em objeto
const csvRowSchema = z.object({
  name: z.string().min(1, 'Nome obrigatório'),
  gender: z.enum(['M', 'F'], { errorMap: () => ({ message: 'Gênero deve ser M ou F' }) }),
  // Vazio vira "sem ano".
  birthYear: optionalBirthYearSchema(),
  nationality: z.string().default('BR'),
  // Linha de outro perfil: cria cópia do atleta de origem (o nome e o gênero da linha não são usados).
  sourceAthleteId: z.string().trim().min(1).optional(),
})

const listAthletesQuerySchema = paginationQuerySchema.extend({
  search: z.string().trim().min(1).optional(),
  gender: z.enum(['M', 'F']).optional(),
  // `true`: só os avulsos (de amistoso), para juntá-los a atletas cadastrados. Padrão: só cadastrados.
  guest: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  active: z.enum(['true', 'false']).transform((v) => v === 'true').optional(),
  // Id do clube atual, ou `none` para quem está sem clube.
  clubId: z.string().min(1).optional(),
  // Pendência de cadastro: sem ano de nascimento.
  missing: z.enum(['birthYear']).optional(),
  // Lixeira: só os excluídos (para restaurar).
  deleted: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  sort: z.enum(['name', 'recent']).default('name'),
})

/** Nome (sem caixa) ou, para código de 6 dígitos, o código público exato. */
function searchByNameOrCode(term: string) {
  const byName = ilike(athletes.name, `%${escapeLike(term)}%`)
  return isAthleteCode(term) ? or(byName, eq(athletes.publicCode, Number(term))) : byName
}

export async function athletesRoutes(app: FastifyInstance) {
  // Admin: lista paginada com clube atual no tenant padrão. Inclui o ano de nascimento.
  app.get('/athletes', async (request) => {
    const query = listAthletesQuerySchema.parse(request.query)
    const tenantId = requestTenantId(request)
    const where = and(
      eq(athletes.tenantId, tenantId),
      query.deleted ? isNotNull(athletes.deletedAt) : isNull(athletes.deletedAt),
      // Avulsos (de amistoso) só com `guest=true`: não são filiados nem têm cadastro completo.
      eq(athletes.guest, query.guest),
      // Avulsos: só os desta federação (pelo tenant do torneio de origem).
      query.guest ? eq(athletes.guestTenantId, tenantId) : undefined,
      query.search ? searchByNameOrCode(query.search) : undefined,
      query.gender ? eq(athletes.gender, query.gender) : undefined,
      query.active !== undefined ? eq(athletes.active, query.active) : undefined,
      query.missing === 'birthYear' ? isNull(athletes.birthYear) : undefined,
      query.clubId === 'none' ? isNull(athleteAffiliations.id) : query.clubId ? eq(athleteAffiliations.clubId, query.clubId) : undefined,
    )
    const activeAffiliation = and(
      eq(athleteAffiliations.athleteId, athletes.id),
      eq(athleteAffiliations.tenantId, tenantId),
      isNull(athleteAffiliations.endedAt),
    )

    return paginate(
      query,
      (limit, offset) =>
        db
          .select({
            id: athletes.id,
            publicCode: athletes.publicCode,
            name: athletes.name,
            gender: athletes.gender,
            birthYear: athletes.birthYear,
            nationality: athletes.nationality,
            photoUrl: athletes.photoUrl,
            active: athletes.active,
            createdAt: athletes.createdAt,
            clubId: clubs.id,
            clubName: clubs.name,
            clubSlug: clubs.slug,
            affiliationStart: athleteAffiliations.startedAt,
          })
          .from(athletes)
          .leftJoin(athleteAffiliations, activeAffiliation)
          .leftJoin(clubs, eq(clubs.id, athleteAffiliations.clubId))
          .where(where)
          .orderBy(...(query.sort === 'recent' ? [desc(athletes.createdAt), asc(athletes.id)] : [asc(athletes.name), asc(athletes.id)]))
          .limit(limit)
          .offset(offset),
      async () => {
        const [row] = await db.select({ total: count() }).from(athletes).leftJoin(athleteAffiliations, activeAffiliation).where(where)
        return row?.total ?? 0
      },
    )
  })

  // Público: busca por nome (sem ano de nascimento) com o clube atual no tenant padrão.
  // Ignora caixa e acentos com translate/lower do Postgres, sem extensão. Registrada como rota estática,
  // que o Fastify prioriza sobre `/athletes/:id`.
  app.get('/athletes/search', async (request) => {
    const query = athleteSearchQuerySchema.parse(request.query)
    const tenantId = requestTenantId(request)
    const folded = sql`translate(lower(${athletes.name}), ${ACCENTED_CHARS}, ${PLAIN_CHARS})`
    const nameMatch = and(...toSearchPatterns(query.q).map((pattern) => sql`${folded} like ${pattern}`))
    const where = and(
      eq(athletes.tenantId, tenantId),
      isNull(athletes.deletedAt),
      isAthleteCode(query.q) ? or(nameMatch, eq(athletes.publicCode, Number(query.q))) : nameMatch,
    )

    return paginate(
      query,
      (limit, offset) =>
        db
          .select({ ...publicAthleteColumns, clubName: clubs.name, clubSlug: clubs.slug })
          .from(athletes)
          .leftJoin(
            athleteAffiliations,
            and(
              eq(athleteAffiliations.athleteId, athletes.id),
              eq(athleteAffiliations.tenantId, tenantId),
              isNull(athleteAffiliations.endedAt),
            ),
          )
          .leftJoin(clubs, eq(clubs.id, athleteAffiliations.clubId))
          .where(where)
          .orderBy(asc(athletes.name), asc(athletes.id))
          .limit(limit)
          .offset(offset),
      async () => {
        const [row] = await db.select({ total: count() }).from(athletes).where(where)
        return row?.total ?? 0
      },
    )
  })

  app.get('/athletes/:id', async (request, reply) => {
    const { id } = request.params as { id: string }
    const [athlete] = await db.select().from(athletes).where(and(eq(athletes.id, id), isNull(athletes.deletedAt)))
    if (!athlete) return reply.status(404).send({ error: 'Athlete not found' })
    return athlete
  })

  // Rota pública: não expõe o ano de nascimento
  app.get('/athletes/:id/profile', async (request, reply) => {
    const { id } = request.params as { id: string }

    // Seleciona apenas campos seguros para exposição pública
    const [athlete] = await db
      .select(publicAthleteColumns)
      .from(athletes)
      .where(and(eq(athletes.id, id), isNull(athletes.deletedAt)))

    if (!athlete) return reply.status(404).send({ error: 'Athlete not found' })

    const [currentAffiliation] = await db
      .select({
        clubId: clubs.id,
        clubName: clubs.name,
        clubSlug: clubs.slug,
        city: clubs.city,
        state: clubs.state,
        startedAt: athleteAffiliations.startedAt,
      })
      .from(athleteAffiliations)
      .leftJoin(clubs, eq(clubs.id, athleteAffiliations.clubId))
      .where(and(eq(athleteAffiliations.athleteId, id), isNull(athleteAffiliations.endedAt)))
      .limit(1)

    // Busca entradas de ranking onde o atleta aparece (simples ou dupla)
    const entriesAsAthlete1 = await db
      .select({
        rankingId: rankingEntries.rankingId,
        position: rankingEntries.position,
        totalPoints: rankingEntries.totalPoints,
        athleteId: rankingEntries.athleteId,
        athlete2Id: rankingEntries.athlete2Id,
      })
      .from(rankingEntries)
      .where(eq(rankingEntries.athleteId, id))

    const entriesAsAthlete2 = await db
      .select({
        rankingId: rankingEntries.rankingId,
        position: rankingEntries.position,
        totalPoints: rankingEntries.totalPoints,
        athleteId: rankingEntries.athleteId,
        athlete2Id: rankingEntries.athlete2Id,
      })
      .from(rankingEntries)
      .where(eq(rankingEntries.athlete2Id, id))

    const allEntries = [...entriesAsAthlete1, ...entriesAsAthlete2]

    const rankingIds = [...new Set(allEntries.map((e) => e.rankingId))]
    const rankingList = rankingIds.length
      ? await db
          .select({ id: rankings.id, name: rankings.name, discipline: rankings.discipline, year: rankings.year })
          .from(rankings)
          .where(inArray(rankings.id, rankingIds))
      : []
    const rankingMap = new Map(rankingList.map((r) => [r.id, r]))

    const rankingPositions = allEntries.map((e) => ({
      rankingId: e.rankingId,
      rankingName: rankingMap.get(e.rankingId)?.name ?? '',
      discipline: rankingMap.get(e.rankingId)?.discipline ?? '',
      year: rankingMap.get(e.rankingId)?.year ?? 0,
      position: e.position,
      totalPoints: e.totalPoints,
      partnerId: e.athleteId === id ? (e.athlete2Id ?? null) : e.athleteId,
    }))

    const partnerIds = [...new Set(rankingPositions.map((r) => r.partnerId).filter(Boolean) as string[])]
    const partnerList = partnerIds.length
      ? await db
          .select({ id: athletes.id, name: athletes.name })
          .from(athletes)
          .where(inArray(athletes.id, partnerIds))
      : []
    const partnerMap = new Map(partnerList.map((p) => [p.id, p.name]))

    const rankingPositionsEnriched = rankingPositions.map((r) => ({
      ...r,
      partnerName: r.partnerId ? (partnerMap.get(r.partnerId) ?? null) : null,
    }))

    // Histórico de torneios: inscrições aprovadas, sozinho ou em qualquer dupla (inclusive duplas excluídas)
    const myPairs = await db.select({ id: pairs.id }).from(pairs)
      .where(or(eq(pairs.athlete1Id, id), eq(pairs.athlete2Id, id)))
    const pairIds = myPairs.map((p) => p.id)
    const allRegs = await selectRegistrations(and(
      eq(tournamentRegistrations.status, 'approved'),
      or(eq(tournamentRegistrations.athleteId, id), pairIds.length ? inArray(tournamentRegistrations.pairId, pairIds) : undefined),
    ))

    const categoryIds = [...new Set(allRegs.map((r) => r.categoryId))]
    const categoryList = categoryIds.length
      ? await db.select().from(tournamentCategories).where(inArray(tournamentCategories.id, categoryIds))
      : []
    const categoryMap = new Map(categoryList.map((c) => [c.id, c]))

    const tournamentIds = [...new Set(categoryList.map((c) => c.tournamentId))]
    const tournamentList = tournamentIds.length
      ? await db.select().from(tournaments).where(inArray(tournaments.id, tournamentIds))
      : []
    const tournamentMap = new Map(tournamentList.map((t) => [t.id, t]))

    // Torneio oculto (cópia de teste, em preparação) não entra no histórico.
    const tournamentHistory = allRegs.filter((reg) => {
      const category = categoryMap.get(reg.categoryId)
      return !(category && tournamentMap.get(category.tournamentId)?.hidden)
    }).map((reg) => {
      const category = categoryMap.get(reg.categoryId)
      const tournament = category ? tournamentMap.get(category.tournamentId) : null
      return {
        registrationId: reg.id,
        seed: reg.seed,
        finalPlacement: reg.finalPlacement,
        categoryId: reg.categoryId,
        categoryName: category?.name ?? '',
        discipline: category?.discipline ?? '',
        tournamentId: tournament?.id ?? '',
        tournamentName: tournament?.name ?? '',
        tournamentSlug: tournament?.slug ?? '',
        tournamentStatus: tournament?.status ?? '',
        startDate: tournament?.startDate ?? '',
        endDate: tournament?.endDate ?? '',
        level: tournament?.level ?? '',
        city: tournament?.city ?? '',
        state: tournament?.state ?? '',
      }
    }).sort((a, b) => b.startDate.localeCompare(a.startDate))

    return {
      athlete,
      currentClub: currentAffiliation ?? null,
      rankingPositions: rankingPositionsEnriched,
      tournamentHistory,
    }
  })

  // NOTA: GET /athletes/:id/affiliations foi removido daqui.
  // A rota vive em affiliations.ts com payload mais completo.

  app.post('/athletes', async (request, reply) => {
    const body = createAthleteSchema.parse(request.body)
    const tenantId = requestTenantId(request)
    const athlete = await db.transaction(async (tx) => {
      const [publicCode] = await allocateAthleteCodes(tx, 1)
      const [row] = await tx.insert(athletes).values({ id: randomUUID(), tenantId, publicCode: publicCode!, ...body }).returning()
      return row!
    })
    return reply.status(201).send(athlete)
  })

  // Fase B: atleta de outro perfil. Sem `sourceAthleteId` no corpo (`{ sourceAthleteId, birthYear? }`), é a cópia.
  app.post('/athletes/import-candidates', async (request) => {
    const body = importCandidatesBodySchema.parse(request.body)
    return { data: await findImportCandidates(requestTenantId(request), body.people) }
  })

  app.post('/athletes/import-from-profile', async (request, reply) => {
    const body = importFromProfileBodySchema.parse(request.body)
    const tenantId = requestTenantId(request)
    try {
      const athlete = await db.transaction((tx) => importAthleteFromProfile(tx, tenantId, { sourceAthleteId: body.sourceAthleteId, birthYear: body.birthYear }))
      return reply.status(201).send(athlete)
    } catch (err) {
      if (err instanceof AthleteImportError) {
        return reply.status(err.status).send({ error: err.message, code: err.code, ...(err.details ? { details: err.details } : {}) })
      }
      throw err
    }
  })

  app.post('/athletes/import-csv', async (request, reply) => {
    const body = request.body as unknown[]
    if (!Array.isArray(body)) {
      return reply.status(400).send({ error: 'Body deve ser um array de objetos' })
    }

    const created: string[] = []
    const errors: { row: number; reason: string }[] = []
    const valid: { row: number; data: z.infer<typeof csvRowSchema> }[] = []

    for (let i = 0; i < body.length; i++) {
      const parsed = csvRowSchema.safeParse(body[i])
      if (!parsed.success) {
        const reason = parsed.error.errors.map((e) => e.message).join(', ')
        errors.push({ row: i + 1, reason })
        continue
      }
      valid.push({ row: i + 1, data: parsed.data })
    }

    const tenantId = requestTenantId(request)
    let imported = 0
    await db.transaction(async (tx) => {
      // Só as linhas novas gastam código; a cópia de outro perfil repete o código da origem.
      const codes = await allocateAthleteCodes(tx, valid.filter(({ data }) => !data.sourceAthleteId).length)
      let nextCode = 0
      for (const { row, data } of valid) {
        // Savepoint por linha: a falha de uma não desfaz as outras.
        try {
          if (data.sourceAthleteId) {
            const sourceAthleteId = data.sourceAthleteId
            const athlete = await tx.transaction((sp) => importAthleteFromProfile(sp, tenantId, { sourceAthleteId, birthYear: data.birthYear ?? null }))
            created.push(athlete.name)
            imported++
            continue
          }
          const [athlete] = await tx.transaction((sp) =>
            sp.insert(athletes).values({ id: randomUUID(), tenantId, publicCode: codes[nextCode++]!, ...data }).returning(),
          )
          created.push(athlete!.name)
        } catch (err: unknown) {
          const msg =
            err instanceof AthleteImportError && err.code === 'SOURCE_ATHLETE_NOT_FOUND'
              ? 'Atleta de origem não encontrado.'
              : err instanceof AthleteImportError && err.code === 'ATHLETE_ALREADY_IN_PROFILE'
                ? 'Este atleta já está neste perfil.'
                : 'Não foi possível criar o atleta desta linha.'
          errors.push({ row, reason: msg })
        }
      }
    })

    return reply.status(200).send({
      total: body.length,
      created: created.length,
      imported,
      failed: errors.length,
      createdNames: created,
      errors,
    })
  })

  app.put('/athletes/:id', async (request, reply) => {
    const { id } = request.params as { id: string }
    const body = updateAthleteSchema.parse(request.body)
    const [athlete] = await db.update(athletes).set({ ...body, updatedAt: new Date() }).where(and(eq(athletes.id, id), isNull(athletes.deletedAt))).returning()
    if (!athlete) return reply.status(404).send({ error: 'Athlete not found' })
    return athlete
  })

  app.delete('/athletes/:id', async (request, reply) => {
    const { id } = request.params as { id: string }
    const [found] = await db.select({ id: athletes.id }).from(athletes).where(and(eq(athletes.id, id), isNull(athletes.deletedAt)))
    if (!found) return reply.status(404).send({ error: 'Atleta não encontrado.', code: 'ATHLETE_NOT_FOUND' })
    const reason = deleteBlocker((await loadUsage([id])).get(id) ?? EMPTY_USAGE)
    if (reason) return reply.status(409).send({ error: reason, code: 'ATHLETE_IN_USE' })
    await db.update(athletes).set({ deletedAt: new Date(), updatedAt: new Date() }).where(and(eq(athletes.id, id), isNull(athletes.deletedAt)))
    return reply.status(204).send()
  })

  // Uso do atleta (inscrições e rankings): a tela mostra antes de excluir.
  app.get('/athletes/:id/usage', async (request, reply) => {
    const { id } = request.params as { id: string }
    const [found] = await db.select({ id: athletes.id }).from(athletes).where(eq(athletes.id, id))
    if (!found) return reply.status(404).send({ error: 'Atleta não encontrado.', code: 'ATHLETE_NOT_FOUND' })
    const usage = (await loadUsage([id])).get(id) ?? EMPTY_USAGE
    return { ...usage, blocker: deleteBlocker(usage) }
  })

  // Lixeira: devolve um atleta excluído.
  app.post('/athletes/:id/restore', async (request, reply) => {
    const { id } = request.params as { id: string }
    try {
      const [athlete] = await db.update(athletes).set({ deletedAt: null, updatedAt: new Date() }).where(and(eq(athletes.id, id), isNotNull(athletes.deletedAt))).returning({ id: athletes.id, name: athletes.name })
      if (!athlete) return reply.status(404).send({ error: 'Atleta excluído não encontrado.', code: 'ATHLETE_NOT_FOUND' })
      return athlete
    } catch (err) {
      if ((err as { code?: string }).code === '23505') return reply.status(409).send({ error: 'O código deste atleta já está em uso por outro cadastro ativo.', code: 'CODE_TAKEN' })
      throw err
    }
  })

  // Ações em lote: ativar, desativar ou excluir vários atletas de uma vez.
  app.post('/athletes/bulk', async (request) => {
    const body = bulkAthletesBodySchema.parse(request.body)
    return applyBulk(requestTenantId(request), body)
  })
}
