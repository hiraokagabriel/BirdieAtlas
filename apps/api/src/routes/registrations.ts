import type { FastifyInstance } from 'fastify'
import { and, asc, eq, inArray, isNotNull, isNull, ne, or } from 'drizzle-orm'
import { randomUUID } from 'crypto'
import {
  approveRegistrationBodySchema,
  registerBodySchema,
  registrationIdParamsSchema,
  tournamentRegistrationsParamsSchema,
  tournamentRegistrationsQuerySchema,
  updateRegistrationBodySchema,
  type RegistrationResponse,
  type RegistrationStatus,
} from '@birdie-atlas/validators'
import { db } from '../db/index.js'
import { qualifierLabels } from '../db/qualifier-slots.js'
import { countRegistrations, selectRegistrations, type ResolvedRegistration } from '../db/registrations.js'
import {
  athleteAffiliations, athletes, clubs, matches, pairs, tournamentCategories, tournamentRegistrations, tournaments,
} from '../db/schema.js'
import { buildCsv, csvAttachmentHeader } from '../domain/csv.js'
import { genderMismatches } from '../domain/gender-mismatch.js'
import { checkRegistrationEligibility } from '../domain/eligibility.js'
import { paginate } from '../domain/pagination.js'
import { requestTenantId } from '../middleware/tenant-scope.js'
import { autoMergeTwins } from './guest-merge.js'
import { assertInTenant } from '../services/tenant-scope.js'
import { canEditRegistration, checkInError, validateRegistrationStatusChange } from '../domain/registration-rules.js'

export async function athleteNames(ids: string[]): Promise<Map<string, string>> {
  if (!ids.length) return new Map()
  const rows = await db.select({ id: athletes.id, name: athletes.name }).from(athletes).where(inArray(athletes.id, ids))
  return new Map(rows.map((a) => [a.id, a.name]))
}

type AthleteInfo = { gender: 'M' | 'F'; guest: boolean }

async function athleteGenders(ids: string[]): Promise<Map<string, AthleteInfo>> {
  if (!ids.length) return new Map()
  const rows = await db.select({ id: athletes.id, gender: athletes.gender, guest: athletes.guest }).from(athletes).where(inArray(athletes.id, ids))
  return new Map(rows.map((a) => [a.id, { gender: a.gender, guest: a.guest }]))
}

/** Clube atual (afiliação sem data de término) de cada atleta. */
export async function currentClubNames(ids: string[], tenantId: string): Promise<Map<string, string>> {
  if (!ids.length) return new Map()
  const rows = await db
    .select({ athleteId: athleteAffiliations.athleteId, clubName: clubs.name })
    .from(athleteAffiliations)
    .innerJoin(clubs, eq(clubs.id, athleteAffiliations.clubId))
    .where(and(inArray(athleteAffiliations.athleteId, ids), isNull(athleteAffiliations.endedAt), eq(athleteAffiliations.tenantId, tenantId)))
    .orderBy(asc(athleteAffiliations.startedAt))
  return new Map(rows.map((r) => [r.athleteId, r.clubName]))
}

const REGISTRATION_STATUS_LABELS: Record<RegistrationStatus, string> = {
  pending: 'Pendente',
  approved: 'Aprovada',
  rejected: 'Recusada',
}

/**
 * Inscrições públicas (não recusadas) das categorias: só nomes, nunca dado pessoal. Usada pela lista de inscritos
 * da categoria e pelas chaves publicadas do torneio (`GET /tournaments/:id/brackets`).
 * Vagas de outra categoria em aberto entram sem atleta, com o rótulo da colocação (`qualifierLabel`).
 */
export async function publicRegistrations(categoryIds: string[]) {
  if (categoryIds.length === 0) return []
  const regs = await selectRegistrations(
    and(inArray(tournamentRegistrations.categoryId, categoryIds), ne(tournamentRegistrations.status, 'rejected')),
  )
  const openSlots = await db.select().from(tournamentRegistrations).where(and(
    inArray(tournamentRegistrations.categoryId, categoryIds),
    isNull(tournamentRegistrations.deletedAt),
    isNotNull(tournamentRegistrations.qualifierPlacement),
    isNull(tournamentRegistrations.athleteId),
    isNull(tournamentRegistrations.pairId),
    ne(tournamentRegistrations.status, 'rejected'),
  )).orderBy(asc(tournamentRegistrations.qualifierPlacement), asc(tournamentRegistrations.id))
  const names = await namesFor(regs)
  const labels = await qualifierLabels(db, [...regs.map((r) => r.id), ...openSlots.map((s) => s.id)])
  return [
    ...regs.map((r) => ({
      id: r.id,
      categoryId: r.categoryId,
      pairId: r.pairId,
      athleteId: r.athleteId,
      athlete2Id: r.athlete2Id,
      athleteName: names.get(r.athleteId) ?? null,
      athlete2Name: r.athlete2Id ? (names.get(r.athlete2Id) ?? null) : null,
      seed: r.seed,
      status: r.status,
      rankingPointsAtEntry: r.rankingPointsAtEntry,
      // Colocação final (só preenchida quando o torneio é encerrado): alimenta o pódio público.
      finalPlacement: r.finalPlacement,
      qualifierLabel: labels.get(r.id) ?? null,
    })),
    ...openSlots.map((s) => ({
      id: s.id,
      categoryId: s.categoryId,
      pairId: null,
      athleteId: null,
      athlete2Id: null,
      athleteName: null,
      athlete2Name: null,
      seed: s.seed,
      status: s.status,
      rankingPointsAtEntry: s.rankingPointsAtEntry,
      finalPlacement: s.finalPlacement,
      qualifierLabel: labels.get(s.id) ?? null,
    })),
  ]
}

const QUALIFIER_SLOT_MANAGED = { error: 'Esta vaga é gerida pelo sistema: configure-a na categoria.', code: 'QUALIFIER_SLOT_MANAGED' }

/** Vaga de outra categoria (com colocação): quem a gere é a categoria de origem, não a inscrição. */
async function isQualifierSlot(registrationId: string): Promise<boolean> {
  const [row] = await db.select({ placement: tournamentRegistrations.qualifierPlacement }).from(tournamentRegistrations)
    .where(and(eq(tournamentRegistrations.id, registrationId), isNull(tournamentRegistrations.deletedAt)))
  return row !== undefined && row.placement !== null
}

async function namesFor(regs: ResolvedRegistration[]): Promise<Map<string, string>> {
  return athleteNames([...new Set(regs.flatMap((r) => [r.athleteId, r.athlete2Id].filter(Boolean) as string[]))])
}

function toResponse(reg: ResolvedRegistration, names: Map<string, string>, clubNames: Map<string, string>, genders: Map<string, AthleteInfo>): RegistrationResponse {
  const g1 = genders.get(reg.athleteId)?.gender
  const g2 = reg.athlete2Id ? genders.get(reg.athlete2Id)?.gender ?? null : null
  const [mismatch1, mismatch2] = g1 ? genderMismatches(reg.discipline, g1, g2) : [false, false]
  return {
    id: reg.id,
    tournamentId: reg.tournamentId,
    categoryId: reg.categoryId,
    pairId: reg.pairId,
    athleteId: reg.athleteId,
    athlete2Id: reg.athlete2Id,
    athleteName: names.get(reg.athleteId) ?? null,
    athlete2Name: reg.athlete2Id ? (names.get(reg.athlete2Id) ?? null) : null,
    athleteClub: clubNames.get(reg.athleteId) ?? null,
    athlete2Club: reg.athlete2Id ? (clubNames.get(reg.athlete2Id) ?? null) : null,
    athleteGenderMismatch: mismatch1,
    athlete2GenderMismatch: mismatch2,
    athleteGender: g1 ?? null,
    athlete2Gender: g2,
    athleteGuest: genders.get(reg.athleteId)?.guest ?? false,
    athlete2Guest: reg.athlete2Id ? genders.get(reg.athlete2Id)?.guest ?? false : false,
    seed: reg.seed,
    status: reg.status,
    notes: reg.notes,
    checkedInAt: reg.checkedInAt ? reg.checkedInAt.toISOString() : null,
    createdAt: reg.createdAt.toISOString(),
    updatedAt: reg.updatedAt.toISOString(),
  }
}

async function toResponses(regs: ResolvedRegistration[], tenantId: string): Promise<RegistrationResponse[]> {
  const ids = [...new Set(regs.flatMap((r) => [r.athleteId, r.athlete2Id].filter(Boolean) as string[]))]
  const [names, clubNames, genders] = await Promise.all([athleteNames(ids), currentClubNames(ids, tenantId), athleteGenders(ids)])
  return regs.map((r) => toResponse(r, names, clubNames, genders))
}

type TxResult = { ok: true; id: string } | { ok: false; error: { code: string; message: string } }

async function isInDraw(registrationId: string): Promise<boolean> {
  const [row] = await db.select({ id: matches.id }).from(matches)
    .where(or(eq(matches.registration1Id, registrationId), eq(matches.registration2Id, registrationId)))
    .limit(1)
  return row !== undefined
}

/** Partida com os dois lados definidos que já começou ou terminou (bye e partida pendente não contam). */
async function hasPlayedMatch(registrationId: string): Promise<boolean> {
  const [row] = await db.select({ id: matches.id }).from(matches)
    .where(and(
      or(eq(matches.registration1Id, registrationId), eq(matches.registration2Id, registrationId)),
      isNotNull(matches.registration1Id), isNotNull(matches.registration2Id), ne(matches.status, 'pending'),
    ))
    .limit(1)
  return row !== undefined
}

async function loadTournament(id: string) {
  const [tournament] = await db.select().from(tournaments).where(and(eq(tournaments.id, id), isNull(tournaments.deletedAt)))
  return tournament
}

export async function registrationsRoutes(app: FastifyInstance) {
  // Público: quem está na disputa. Recusadas ficam de fora e `notes` (motivo interno) nunca sai daqui.
  app.get('/tournaments/categories/:categoryId/registrations', async (request) => {
    const { categoryId } = request.params as { categoryId: string }
    return publicRegistrations([categoryId])
  })

  // Admin (ADMIN_ONLY_READS): inscritos por categoria em CSV. Só nome, clube, categoria e status:
  // sem ano de nascimento nem o motivo interno (`notes`).
  app.get('/tournaments/:id/registrations/export.csv', async (request, reply) => {
    const { tournamentId: id } = tournamentRegistrationsParamsSchema.parse({ tournamentId: (request.params as { id: string }).id })
    const tournament = await loadTournament(id)
    if (!tournament) return reply.status(404).send({ error: 'Tournament not found', code: 'TOURNAMENT_NOT_FOUND' })

    const categories = await db.select().from(tournamentCategories)
      .where(and(eq(tournamentCategories.tournamentId, id), isNull(tournamentCategories.deletedAt)))
      .orderBy(asc(tournamentCategories.name), asc(tournamentCategories.id))
    const regs = await selectRegistrations(eq(tournamentCategories.tournamentId, id))
    const names = await namesFor(regs)
    const clubNames = await currentClubNames([...names.keys()], requestTenantId(request))

    const rows = categories.flatMap((category) =>
      regs
        .filter((r) => r.categoryId === category.id)
        .map((r) => {
          const athleteIds = [r.athleteId, r.athlete2Id].filter((v): v is string => v !== null)
          const clubList = [...new Set(athleteIds.map((athleteId) => clubNames.get(athleteId)).filter((v): v is string => !!v))]
          return [
            category.name,
            names.get(r.athleteId) ?? '',
            r.athlete2Id ? (names.get(r.athlete2Id) ?? '') : '',
            clubList.join(' / '),
            r.seed,
            REGISTRATION_STATUS_LABELS[r.status],
          ]
        }),
    )

    const csv = buildCsv(['Categoria', 'Atleta', 'Parceiro(a)', 'Clube', 'Cabeça de chave', 'Status'], rows)
    return reply
      .header('Content-Type', 'text/csv; charset=utf-8')
      .header('Content-Disposition', csvAttachmentHeader(`${tournament.slug}-inscritos`))
      .header('Cache-Control', 'no-store')
      .send(csv)
  })

  // Admin: todas as inscrições do torneio (inclusive recusadas e com motivo), paginadas.
  app.get('/registrations/tournament/:tournamentId', async (request, reply) => {
    const { tournamentId } = tournamentRegistrationsParamsSchema.parse(request.params)
    const query = tournamentRegistrationsQuerySchema.parse(request.query)
    if (!(await loadTournament(tournamentId))) {
      return reply.status(404).send({ error: 'Tournament not found', code: 'TOURNAMENT_NOT_FOUND' })
    }

    const where = and(
      eq(tournamentCategories.tournamentId, tournamentId),
      query.status ? eq(tournamentRegistrations.status, query.status) : undefined,
      query.categoryId ? eq(tournamentRegistrations.categoryId, query.categoryId) : undefined,
    )
    const tenantId = requestTenantId(request)
    return paginate(
      query,
      async (limit, offset) => toResponses(await selectRegistrations(where, { limit, offset }), tenantId),
      () => countRegistrations(where),
    )
  })

  app.post('/tournaments/categories/:categoryId/register', async (request, reply) => {
    const { categoryId } = request.params as { categoryId: string }
    const body = registerBodySchema.parse(request.body)

    const [category] = await db.select().from(tournamentCategories)
      .where(and(eq(tournamentCategories.id, categoryId), isNull(tournamentCategories.deletedAt)))
    if (!category) return reply.status(404).send({ error: 'Category not found', code: 'CATEGORY_NOT_FOUND' })

    const tournament = await loadTournament(category.tournamentId)
    if (!tournament) return reply.status(404).send({ error: 'Tournament not found', code: 'TOURNAMENT_NOT_FOUND' })
    if (!canEditRegistration(tournament.status)) {
      return reply.status(409).send({ error: 'O torneio não aceita mais inscrições (encerrado ou cancelado).', code: 'TOURNAMENT_LOCKED' })
    }
    const tenantId = requestTenantId(request)
    if (body.pairId && (await assertInTenant([{ kind: 'pair', id: body.pairId }], tenantId))) {
      return reply.status(404).send({ error: 'Pair not found', code: 'PAIR_NOT_FOUND' })
    }
    const foreignAthlete = await assertInTenant(
      [body.athleteId, body.athlete2Id].filter((id): id is string => id !== undefined).map((id) => ({ kind: 'athlete' as const, id })),
      tenantId,
    )
    if (foreignAthlete) return reply.status(404).send({ error: 'Atleta não encontrado.', code: 'ATHLETE_NOT_FOUND' })

    // Quem participa: os dois atletas da dupla informada, ou os atletas do corpo.
    let participantIds: string[]
    let existingPair: typeof pairs.$inferSelect | undefined
    if (body.pairId) {
      ;[existingPair] = await db.select().from(pairs).where(and(eq(pairs.id, body.pairId), isNull(pairs.deletedAt)))
      if (!existingPair) return reply.status(404).send({ error: 'Pair not found', code: 'PAIR_NOT_FOUND' })
      participantIds = [existingPair.athlete1Id, existingPair.athlete2Id]
    } else {
      participantIds = [body.athleteId, body.athlete2Id].filter((id): id is string => id !== undefined)
    }

    const athleteRows = await db.select({ id: athletes.id, gender: athletes.gender, active: athletes.active }).from(athletes)
      .where(and(inArray(athletes.id, participantIds), isNull(athletes.deletedAt)))
    if (athleteRows.length !== new Set(participantIds).size) {
      return reply.status(404).send({ error: 'Atleta não encontrado.', code: 'ATHLETE_NOT_FOUND' })
    }
    const participants = participantIds.map((id) => athleteRows.find((a) => a.id === id)!)

    // Tudo que depende do estado da categoria roda sob o lock dela: duas inscrições simultâneas
    // não passam juntas pelo limite de vagas nem inscrevem o mesmo atleta (sozinho e em dupla).
    const result = await db.transaction(async (tx): Promise<TxResult> => {
      await tx.select({ id: tournamentCategories.id }).from(tournamentCategories)
        .where(eq(tournamentCategories.id, categoryId)).for('update')

      const taking = await selectRegistrations(
        and(eq(tournamentRegistrations.categoryId, categoryId), ne(tournamentRegistrations.status, 'rejected')),
        { executor: tx },
      )
      const eligibility = checkRegistrationEligibility({
        discipline: category.discipline,
        athletes: participants,
        takenAthleteIds: new Set(taking.flatMap((r) => [r.athleteId, r.athlete2Id].filter(Boolean) as string[])),
        maxEntries: category.maxEntries,
        currentEntries: taking.length,
      })
      if (eligibility) return { ok: false, error: eligibility }

      let athleteId: string | null = null
      let pairId: string | null = null
      if (participants.length === 2) {
        const [first, second] = participantIds as [string, string]
        const pair = existingPair ?? (await tx.select().from(pairs).where(and(
          eq(pairs.tenantId, tournament.tenantId),
          eq(pairs.discipline, category.discipline),
          isNull(pairs.deletedAt),
          or(
            and(eq(pairs.athlete1Id, first), eq(pairs.athlete2Id, second)),
            and(eq(pairs.athlete1Id, second), eq(pairs.athlete2Id, first)),
          ),
        )).orderBy(asc(pairs.createdAt), asc(pairs.id)).limit(1))[0]

        if (pair && pair.discipline !== category.discipline) return { ok: false, error: { code: 'PAIR_DISCIPLINE_MISMATCH', message: 'A dupla é de outra disciplina.' } }
        if (pair && !pair.active) return { ok: false, error: { code: 'PAIR_INACTIVE', message: 'A dupla está inativa. Reative-a em Duplas antes de inscrever.' } }

        pairId = pair?.id ?? (await tx.insert(pairs).values({
          id: randomUUID(), tenantId: tournament.tenantId, athlete1Id: first, athlete2Id: second, discipline: category.discipline,
        }).returning())[0]!.id
      } else {
        athleteId = participantIds[0]!
      }

      const [created] = await tx.insert(tournamentRegistrations).values({
        id: randomUUID(), categoryId, athleteId, pairId, seed: body.seed, status: 'pending',
      }).returning()
      return { ok: true, id: created!.id }
    })

    if (!result.ok) {
      const status = result.error.code === 'ATHLETE_ALREADY_REGISTERED' || result.error.code === 'CATEGORY_FULL' || result.error.code === 'PAIR_INACTIVE' ? 409 : 422
      return reply.status(status).send({ error: result.error.message, code: result.error.code })
    }

    const [created] = await selectRegistrations(eq(tournamentRegistrations.id, result.id))
    await autoMergeTwins([created?.athleteId, created?.athlete2Id].filter((id): id is string => !!id), tenantId)
    const [reg] = await selectRegistrations(eq(tournamentRegistrations.id, result.id))
    return reply.status(201).send((await toResponses([reg!], tenantId))[0]!)
  })

  // Edição da inscrição: status, categoria (remanejar), atletas (substituir atleta ou trocar parceiro(a)) e cabeça de chave.
  app.patch('/registrations/:registrationId', async (request, reply) => {
    const { registrationId } = registrationIdParamsSchema.parse(request.params)
    const body = updateRegistrationBodySchema.parse(request.body)
    if (await isQualifierSlot(registrationId)) return reply.status(409).send(QUALIFIER_SLOT_MANAGED)

    const [current] = await selectRegistrations(eq(tournamentRegistrations.id, registrationId))
    if (!current) return reply.status(404).send({ error: 'Registration not found', code: 'REGISTRATION_NOT_FOUND' })

    const tournament = await loadTournament(current.tournamentId)
    if (!tournament || !canEditRegistration(tournament.status)) {
      return reply.status(409).send({ error: 'O torneio não permite mais alterações.', code: 'TOURNAMENT_LOCKED' })
    }

    const tenantId = requestTenantId(request)
    if (body.categoryId && (await assertInTenant([{ kind: 'category', id: body.categoryId }], tenantId))) {
      return reply.status(404).send({ error: 'Categoria não encontrada.', code: 'CATEGORY_NOT_FOUND' })
    }
    const foreignAthlete = await assertInTenant(
      [body.athleteId, body.athlete2Id].filter((id): id is string => !!id).map((id) => ({ kind: 'athlete' as const, id })),
      tenantId,
    )
    if (foreignAthlete) return reply.status(404).send({ error: 'Atleta não encontrado.', code: 'ATHLETE_NOT_FOUND' })

    const nextStatus = body.status ?? current.status
    const changesStatus = nextStatus !== current.status
    if (changesStatus) {
      const transitionError = validateRegistrationStatusChange(current.status, nextStatus, body.notes)
      if (transitionError) return reply.status(422).send({ error: transitionError, code: 'INVALID_REGISTRATION_TRANSITION' })
    }

    const targetCategoryId = body.categoryId ?? current.categoryId
    const changesCategory = targetCategoryId !== current.categoryId
    const nextAthlete1 = body.athleteId ?? current.athleteId
    const nextAthlete2 = body.athlete2Id !== undefined ? body.athlete2Id : current.athlete2Id
    const changesParticipants = nextAthlete1 !== current.athleteId || nextAthlete2 !== current.athlete2Id
    const reopens = changesStatus && current.status === 'rejected' // volta a ocupar vaga

    const [target] = await db.select().from(tournamentCategories)
      .where(and(eq(tournamentCategories.id, targetCategoryId), isNull(tournamentCategories.deletedAt)))
    // Amistoso: pode remanejar para qualquer categoria do torneio (inclusive de outra disciplina). Oficial: mesma disciplina.
    if (!target || target.tournamentId !== current.tournamentId || (changesCategory && target.discipline !== current.discipline && tournament.kind !== 'friendly')) {
      return reply.status(422).send({ error: 'A categoria precisa ser do mesmo torneio e da mesma disciplina.', code: 'INVALID_REGISTRATION_CATEGORY' })
    }

    // Quem já está numa chave só pode ser recusado ou movido depois de refazer a chave.
    // Trocar só os atletas (substituição) mantém o lugar na chave e vale só para esta inscrição (as outras do atleta ficam como estão).
    const leavesDraw = changesCategory || (changesStatus && nextStatus !== 'approved')
    if ((leavesDraw || changesParticipants) && (await isInDraw(registrationId))) {
      if (leavesDraw) {
        return reply.status(409).send({ error: 'A inscrição já está em uma chave. Refaça ou remova a chave antes.', code: 'REGISTRATION_IN_DRAW' })
      }
      // Torneio oficial: só antes de jogar; depois, o resultado e a pontuação passariam para outra pessoa.
      if (tournament.kind !== 'friendly' && (await hasPlayedMatch(registrationId))) {
        return reply.status(409).send({ error: 'A inscrição já tem partida jogada ou em andamento: não dá mais para trocar o atleta.', code: 'REGISTRATION_PLAYED' })
      }
    }

    type PatchResult = { ok: true } | { ok: false; status: number; error: { code: string; message: string } }
    const result = await db.transaction(async (tx): Promise<PatchResult> => {
      for (const id of [...new Set([current.categoryId, targetCategoryId])].sort()) {
        await tx.select({ id: tournamentCategories.id }).from(tournamentCategories).where(eq(tournamentCategories.id, id)).for('update')
      }

      let columns: { athleteId: string | null; pairId: string | null } | undefined
      if (changesCategory || changesParticipants || reopens) {
        const ids = [nextAthlete1, ...(nextAthlete2 ? [nextAthlete2] : [])]
        if (ids.length === 2 && ids[0] === ids[1]) {
          return { ok: false, status: 422, error: { code: 'INVALID_PARTICIPANTS', message: 'O(a) parceiro(a) não pode ser a mesma pessoa.' } }
        }
        const rows = await tx.select({ id: athletes.id, gender: athletes.gender, active: athletes.active }).from(athletes)
          .where(and(inArray(athletes.id, ids), isNull(athletes.deletedAt)))
        if (rows.length !== ids.length) return { ok: false, status: 404, error: { code: 'ATHLETE_NOT_FOUND', message: 'Atleta não encontrado.' } }

        // Recusada não ocupa vaga; as demais disputam a categoria de destino (sem contar esta própria inscrição).
        const taking = nextStatus === 'rejected' ? [] : await selectRegistrations(
          and(eq(tournamentRegistrations.categoryId, targetCategoryId), ne(tournamentRegistrations.status, 'rejected'), ne(tournamentRegistrations.id, registrationId)),
          { executor: tx },
        )
        const eligibility = checkRegistrationEligibility({
          discipline: target.discipline,
          athletes: ids.map((id) => rows.find((a) => a.id === id)!),
          takenAthleteIds: new Set(taking.flatMap((r) => [r.athleteId, r.athlete2Id].filter(Boolean) as string[])),
          maxEntries: target.maxEntries,
          currentEntries: taking.length,
        })
        if (eligibility) {
          const conflict = eligibility.code === 'ATHLETE_ALREADY_REGISTERED' || eligibility.code === 'CATEGORY_FULL'
          return { ok: false, status: conflict ? 409 : 422, error: eligibility }
        }

        if (ids.length === 2) {
          const [first, second] = ids as [string, string]
          const [pair] = await tx.select().from(pairs).where(and(
            eq(pairs.tenantId, tournament.tenantId),
            eq(pairs.discipline, target.discipline),
            isNull(pairs.deletedAt),
            or(
              and(eq(pairs.athlete1Id, first), eq(pairs.athlete2Id, second)),
              and(eq(pairs.athlete1Id, second), eq(pairs.athlete2Id, first)),
            ),
          )).orderBy(asc(pairs.createdAt), asc(pairs.id)).limit(1)
          if (pair && !pair.active) return { ok: false, status: 409, error: { code: 'PAIR_INACTIVE', message: 'A dupla está inativa. Reative-a em Duplas antes de usar.' } }
          const pairId = pair?.id ?? (await tx.insert(pairs).values({
            id: randomUUID(), tenantId: tournament.tenantId, athlete1Id: first, athlete2Id: second, discipline: target.discipline,
          }).returning())[0]!.id
          columns = { athleteId: null, pairId }
        } else {
          columns = { athleteId: ids[0]!, pairId: null }
        }
      }

      await tx.update(tournamentRegistrations).set({
        ...(changesCategory ? { categoryId: targetCategoryId } : {}),
        ...(columns ?? {}),
        ...(changesStatus ? { status: nextStatus } : {}),
        ...(body.notes !== undefined ? { notes: body.notes } : {}),
        ...(body.seed !== undefined ? { seed: body.seed } : {}),
        // Deixou de ser aprovada ou trocou de atleta: a presença confirmada não vale mais.
        ...((changesStatus && nextStatus !== 'approved') || changesParticipants ? { checkedInAt: null } : {}),
        updatedAt: new Date(),
      }).where(eq(tournamentRegistrations.id, registrationId))
      return { ok: true }
    })

    if (!result.ok) return reply.status(result.status).send({ error: result.error.message, code: result.error.code })

    // Mesma pessoa com dois perfis (avulso e cadastrado): junta, para o jogador ter uma página só.
    if (changesParticipants) await autoMergeTwins([nextAthlete1, ...(nextAthlete2 ? [nextAthlete2] : [])], tenantId)
    const [updated] = await selectRegistrations(eq(tournamentRegistrations.id, registrationId))
    return (await toResponses([updated!], tenantId))[0]!
  })

  // Idempotente: aprovar uma inscrição já aprovada devolve a inscrição como está.
  app.post('/registrations/:registrationId/approve', async (request, reply) => {
    const { registrationId } = registrationIdParamsSchema.parse(request.params)
    const body = approveRegistrationBodySchema.parse(request.body ?? {})
    if (await isQualifierSlot(registrationId)) return reply.status(409).send(QUALIFIER_SLOT_MANAGED)

    const [current] = await selectRegistrations(eq(tournamentRegistrations.id, registrationId))
    if (!current) return reply.status(404).send({ error: 'Registration not found', code: 'REGISTRATION_NOT_FOUND' })

    const tournament = await loadTournament(current.tournamentId)
    if (!tournament || !canEditRegistration(tournament.status)) {
      return reply.status(409).send({ error: 'O torneio não permite mais alterações.', code: 'TOURNAMENT_LOCKED' })
    }

    if (current.status !== 'approved') {
      const transitionError = validateRegistrationStatusChange(current.status, 'approved', body.notes)
      if (transitionError) return reply.status(422).send({ error: transitionError, code: 'INVALID_REGISTRATION_TRANSITION' })
      await db.update(tournamentRegistrations)
        .set({ status: 'approved', notes: body.notes ?? null, updatedAt: new Date() })
        .where(eq(tournamentRegistrations.id, registrationId))
    }

    const [approved] = await selectRegistrations(eq(tournamentRegistrations.id, registrationId))
    return (await toResponses([approved!], requestTenantId(request)))[0]!
  })

  // Check-in: confirma (POST) ou desfaz (DELETE) a presença no dia. Idempotente.
  for (const method of ['post', 'delete'] as const) {
    app[method]('/registrations/:registrationId/check-in', async (request, reply) => {
      const { registrationId } = registrationIdParamsSchema.parse(request.params)
      const [current] = await selectRegistrations(eq(tournamentRegistrations.id, registrationId))
      if (!current) return reply.status(404).send({ error: 'Registration not found', code: 'REGISTRATION_NOT_FOUND' })

      const tournament = await loadTournament(current.tournamentId)
      if (!tournament || !canEditRegistration(tournament.status)) {
        return reply.status(409).send({ error: 'O torneio não permite mais alterações.', code: 'TOURNAMENT_LOCKED' })
      }
      if (method === 'post') {
        const error = checkInError(current.status)
        if (error) return reply.status(422).send({ error, code: 'REGISTRATION_NOT_APPROVED' })
      }

      // Grava com a condição relida no banco: um PATCH ou DELETE concorrente não deixa presença em inscrição não aprovada ou excluída.
      const checkedInAt = method === 'post' ? (current.checkedInAt ?? new Date()) : null
      const changed = await db.update(tournamentRegistrations).set({ checkedInAt, updatedAt: new Date() })
        .where(and(
          eq(tournamentRegistrations.id, registrationId),
          isNull(tournamentRegistrations.deletedAt),
          ...(method === 'post' ? [eq(tournamentRegistrations.status, 'approved')] : []),
        ))
        .returning({ id: tournamentRegistrations.id })
      if (changed.length === 0) return reply.status(409).send({ error: 'A inscrição mudou durante a operação. Recarregue e tente de novo.', code: 'REGISTRATION_CHANGED' })
      const [updated] = await selectRegistrations(eq(tournamentRegistrations.id, registrationId))
      return (await toResponses([updated!], requestTenantId(request)))[0]!
    })
  }

  app.delete('/tournaments/registrations/:registrationId', async (request, reply) => {
    const { registrationId } = request.params as { registrationId: string }
    if (await isQualifierSlot(registrationId)) return reply.status(409).send(QUALIFIER_SLOT_MANAGED)
    const [current] = await selectRegistrations(eq(tournamentRegistrations.id, registrationId))
    if (!current) return reply.status(404).send({ error: 'Registration not found', code: 'REGISTRATION_NOT_FOUND' })

    const tournament = await loadTournament(current.tournamentId)
    if (!tournament || !canEditRegistration(tournament.status)) {
      return reply.status(409).send({ error: 'O torneio não permite mais alterações.', code: 'TOURNAMENT_LOCKED' })
    }
    if (await isInDraw(registrationId)) {
      return reply.status(409).send({ error: 'A inscrição já está em uma chave. Refaça ou remova a chave antes.', code: 'REGISTRATION_IN_DRAW' })
    }

    await db.update(tournamentRegistrations)
      .set({ deletedAt: new Date(), updatedAt: new Date() })
      .where(eq(tournamentRegistrations.id, registrationId))
    return reply.status(204).send()
  })
}
