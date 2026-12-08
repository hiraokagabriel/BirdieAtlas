import { and, asc, eq, inArray, isNull } from 'drizzle-orm'
import { estimateMatchMinutes, parseTimeOfDay, scoringOfMatch, utcOffsetMinutesFromIso, type AutoScheduleBody } from '@birdie-atlas/validators'
import type { db } from '../db/index.js'
import { athletes, draws, matches, tournamentCategories, tournamentRegistrations, tournaments } from '../db/schema.js'
import { selectRegistrations } from '../db/registrations.js'
import { qualifierLabels } from '../db/qualifier-slots.js'
import { planSchedule, matchRoundLabel, roundOrdinals, type ScheduleMatch } from '../domain/schedule.js'

// Agenda automática (usada pela rota e pelo gancho da eliminatória): propõe (dryRun) ou grava (dryRun: false) o horário estimado das partidas do
// torneio. A quadra da proposta é só estimativa: a quadra de verdade vem ao chamar a partida (routes/courts.ts).
// Como as rotas vizinhas de torneio (`/tournaments/:id/...`), o torneio não é filtrado por tenant:
// a busca é só por id e `deletedAt`.

type Executor = Pick<typeof db, 'select' | 'update'>

interface SchedulePreviewMatch {
  matchId: string
  categoryId: string
  categoryName: string
  discipline: string
  drawId: string
  round: number
  roundLabel: string
  position: number
  /** Só nomes públicos dos atletas; `null` quando o lado ainda não foi definido. */
  participant1: string | null
  participant2: string | null
}

interface AutoScheduleAssignment extends SchedulePreviewMatch {
  courtNumber: number
  scheduledAt: string
}

interface AutoScheduleUnscheduled extends SchedulePreviewMatch {
  reason: string
}

interface AutoSchedulePayload {
  dryRun: boolean
  applied: boolean
  params: Omit<AutoScheduleBody, 'dryRun'>
  summary: { planned: number; unscheduled: number }
  assignments: AutoScheduleAssignment[]
  unscheduled: AutoScheduleUnscheduled[]
  warnings: string[]
  /** Só com `listOnly`: partidas pendentes de categorias sem horário, na ordem de jogo. */
  untimed?: SchedulePreviewMatch[]
}

export type Outcome =
  | { ok: true; payload: AutoSchedulePayload }
  | { ok: false; status: 404 | 409 | 422; error: string; code: string }

export interface AutoScheduleOptions {
  /** Trava o torneio (`FOR UPDATE`). Falso quando o chamador já o travou, como `saveMatchResult`. */
  lock: boolean
  /** Grava horário só das partidas dessa chave. O plano ainda considera o torneio inteiro (quadras ocupadas). */
  onlyDrawId?: string
  /** Guarda o corpo como `lastScheduleParams` ao aplicar. Padrão: sim. O gancho do grupo passa `false`. */
  recordParams?: boolean
}

export async function runAutoSchedule(ex: Executor, tournamentId: string, body: AutoScheduleBody, options: AutoScheduleOptions): Promise<Outcome> {
  const { lock, onlyDrawId, recordParams = true } = options
  const tournamentQuery = ex.select().from(tournaments)
    .where(and(eq(tournaments.id, tournamentId), isNull(tournaments.deletedAt)))
    .$dynamic()
  const [tournament] = await (lock ? tournamentQuery.for('update') : tournamentQuery)
  if (!tournament) return { ok: false, status: 404, error: 'Tournament not found', code: 'TOURNAMENT_NOT_FOUND' }

  if (tournament.status === 'completed' || tournament.status === 'cancelled') {
    const error = tournament.status === 'completed'
      ? 'O torneio está encerrado. Reabra-o para alterar a agenda.'
      : 'O torneio está cancelado e não aceita alterações na agenda.'
    return { ok: false, status: 409, error, code: 'TOURNAMENT_LOCKED' }
  }

  const categories = await ex.select().from(tournamentCategories)
    .where(and(eq(tournamentCategories.tournamentId, tournamentId), isNull(tournamentCategories.deletedAt)))
    .orderBy(asc(tournamentCategories.name), asc(tournamentCategories.id))
  const drawRows = categories.length
    ? await ex.select().from(draws).where(inArray(draws.categoryId, categories.map((c) => c.id))).orderBy(asc(draws.generatedAt), asc(draws.id))
    : []
  // Uma chave por categoria, a mais antiga: a mesma que a aba Agenda e o encerramento usam.
  const drawByCategory = new Map<string, (typeof drawRows)[number]>()
  for (const draw of drawRows) if (!drawByCategory.has(draw.categoryId)) drawByCategory.set(draw.categoryId, draw)
  const activeDraws = [...drawByCategory.values()]

  const matchRows = activeDraws.length
    ? await ex.select().from(matches).where(inArray(matches.drawId, activeDraws.map((d) => d.id)))
    : []
  if (!matchRows.length) {
    return { ok: false, status: 422, error: 'Nenhuma chave foi gerada neste torneio. Gere as chaves antes de agendar.', code: 'NO_MATCHES' }
  }

  // Atletas por inscrição, incluindo inscrições excluídas: partidas antigas ainda as referenciam.
  const registrationIds = [...new Set(matchRows.flatMap((m) => [m.registration1Id, m.registration2Id]).filter((id): id is string => id !== null))]
  const registrations = registrationIds.length
    ? await selectRegistrations(inArray(tournamentRegistrations.id, registrationIds), { includeDeleted: true, executor: ex })
    : []
  const athletesByRegistrationId = new Map<string, string[]>(
    registrations.map((r) => [r.id, r.athlete2Id ? [r.athleteId, r.athlete2Id] : [r.athleteId]]),
  )
  const athleteIds = [...new Set([...athletesByRegistrationId.values()].flat())]
  // Só id e nome: nada de e-mail, CPF, telefone ou nascimento.
  const athleteRows = athleteIds.length
    ? await ex.select({ id: athletes.id, name: athletes.name }).from(athletes).where(inArray(athletes.id, athleteIds))
    : []
  const nameById = new Map(athleteRows.map((a) => [a.id, a.name]))
  // Vaga aberta não tem atleta: o lado mostra o rótulo da vaga ("Campeão de Simples A").
  const slotLabels = await qualifierLabels(ex, registrationIds.filter((id) => !athletesByRegistrationId.has(id)))
  const participantName = (registrationId: string | null): string | null => {
    if (!registrationId) return null
    const ids = athletesByRegistrationId.get(registrationId)
    if (!ids) return slotLabels.get(registrationId) ?? null
    return ids.map((id) => nameById.get(id) ?? '?').join(' / ')
  }

  const scheduleMatches: ScheduleMatch[] = matchRows.map((m) => ({
    id: m.id,
    drawId: m.drawId,
    round: m.round,
    stage: m.stage,
    position: m.position,
    status: m.status,
    registration1Id: m.registration1Id,
    registration2Id: m.registration2Id,
    nextMatchId: m.nextMatchId,
    loserNextMatchId: m.loserNextMatchId,
    scheduledAt: m.scheduledAt,
    courtNumber: m.courtNumber ?? m.plannedCourt,
    groupKey: m.groupKey,
    // Lados vazios com origem de grupo: a vaga da eliminatória ainda não tem atleta.
    awaitsGroupKeys: [
      ...(m.registration1Id === null && m.slot1Source ? [m.slot1Source.groupKey] : []),
      ...(m.registration2Id === null && m.slot2Source ? [m.slot2Source.groupKey] : []),
    ],
  }))

  const categoryById = new Map(categories.map((c) => [c.id, c]))
  const categoryOfDraw = new Map(activeDraws.map((d) => [d.id, categoryById.get(d.categoryId)!]))
  const stageOf = new Map(matchRows.map((m) => [m.id, m.stage]))
  const isGroupMatch = (matchId: string) => stageOf.get(matchId) === 'group'

  // Fases com duração própria, da mais específica à mais geral: final (e 3º lugar), semifinal, eliminatória, grupos.
  // Final e semifinal só valem em chave de eliminação (sem rótulo próprio como "Rodada 3" do todos contra todos).
  const labelOf = new Map(matchRows.map((m) => [m.id, m.roundLabel]))
  const phaseBucketsOf = (m: ScheduleMatch): ('groups' | 'knockout' | 'semifinal' | 'final')[] => {
    if (isGroupMatch(m.id)) return ['groups']
    const stage = stageOf.get(m.id) ?? null
    if (stage === 'third_place') return ['final', 'knockout']
    if ((stage === null || stage === 'knockout') && labelOf.get(m.id) == null) {
      if (m.round === 1) return ['final', 'knockout']
      if (m.round === 2) return ['semifinal', 'knockout']
    }
    return ['knockout']
  }

  // Duração por fase: manual (`phaseMinutes`) ou estimada pela pontuação da fase (`estimateByScoring`).
  const durationOf = (m: ScheduleMatch): number => {
    const manual = phaseBucketsOf(m).map((b) => body.phaseMinutes?.[b]).find((v) => v !== undefined)
    if (manual !== undefined) return manual
    if (!body.estimateByScoring) return body.matchMinutes
    const cat = categoryOfDraw.get(m.drawId)!
    return estimateMatchMinutes(scoringOfMatch(
      { pointsPerSet: cat.pointsPerSet, setPointCap: cat.setPointCap, setsToWin: cat.setsToWin }, cat.roundScoring, { stage: stageOf.get(m.id) ?? null, round: m.round }))
  }

  // Filtro por categoria e fase: só o escolhido é planejado; o resto fica como está.
  // `rounds`: só a eliminatória, pela rodada contada a partir da final (3º lugar conta como a final).
  const knockoutRoundOf = (m: ScheduleMatch): number | null => {
    const stage = stageOf.get(m.id) ?? null
    if (stage === 'third_place') return 1
    if (stage === 'knockout' || (stage === null && labelOf.get(m.id) == null)) return m.round
    return null
  }
  const only = body.phase === 'all' && !body.categoryIds && !body.rounds
    ? undefined
    : new Set(scheduleMatches.filter((m) =>
      (!body.categoryIds || body.categoryIds.includes(categoryOfDraw.get(m.drawId)!.id)) &&
      (body.phase === 'all' || (body.phase === 'groups') === isGroupMatch(m.id)) &&
      (!body.rounds || body.rounds.includes(knockoutRoundOf(m) ?? 0))).map((m) => m.id))

  // Quadras: a categoria com quadras exclusivas usa só elas; as demais, as não reservadas por outras categorias.
  const reserved = new Set(categories.flatMap((c) => c.courts ?? []))
  const shared = Array.from({ length: body.courts }, (_, i) => i + 1).filter((c) => !reserved.has(c))
  const courtsOf = (m: ScheduleMatch): number[] => {
    const own = (categoryOfDraw.get(m.drawId)!.courts ?? []).filter((c) => c <= body.courts)
    const list = own.length ? own : shared
    return list.length ? list : Array.from({ length: body.courts }, (_, i) => i + 1)
  }

  // Modo avançado: início por rodada e categoria, no dia de `startAt` (fuso do próprio `startAt`).
  const ordinalOf = roundOrdinals(scheduleMatches)
  const startOffsetMs = utcOffsetMinutesFromIso(body.startAt) * 60_000
  const startDayMs = Math.floor((new Date(body.startAt).getTime() + startOffsetMs) / 86_400_000) * 86_400_000 - startOffsetMs
  const notBefore = (m: ScheduleMatch): number | undefined => {
    const time = body.roundStarts[categoryOfDraw.get(m.drawId)!.id]?.[(ordinalOf.get(m.id) ?? 1) - 1]
    return time ? startDayMs + parseTimeOfDay(time)! * 60_000 : undefined
  }

  const categoryByDraw = new Map(activeDraws.map((d) => [d.id, categories.find((c) => c.id === d.categoryId)!]))
  const matchById = new Map(matchRows.map((m) => [m.id, m]))
  const describe = (matchId: string): SchedulePreviewMatch => {
    const match = matchById.get(matchId)!
    const category = categoryByDraw.get(match.drawId)!
    return {
      matchId,
      categoryId: category.id,
      categoryName: category.name,
      discipline: category.discipline,
      drawId: match.drawId,
      round: match.round,
      roundLabel: matchRoundLabel(match),
      position: match.position,
      participant1: participantName(match.registration1Id),
      participant2: participantName(match.registration2Id),
    }
  }

  if (body.listOnly) {
    // Só categorias sem nenhum horário marcado: o que já tem horário não entra nem é tocado. Nada é gravado.
    const timedDraws = new Set(matchRows.filter((m) => m.scheduledAt !== null).map((m) => m.drawId))
    const warnings = activeDraws
      .filter((d) => timedDraws.has(d.id) && (!body.categoryIds || body.categoryIds.includes(d.categoryId)))
      .map((d) => `${categoryById.get(d.categoryId)!.name}: ignorada, já tem partidas com horário marcado.`)
    const listed = scheduleMatches
      .filter((m) => m.status === 'pending' && !timedDraws.has(m.drawId) && (!only || only.has(m.id)))
      .sort((a, b) =>
        categoryOfDraw.get(a.drawId)!.name.localeCompare(categoryOfDraw.get(b.drawId)!.name) ||
        (ordinalOf.get(a.id) ?? 1) - (ordinalOf.get(b.id) ?? 1) || a.position - b.position)
    const { dryRun, ...params } = body
    return {
      ok: true,
      payload: {
        dryRun, applied: false, params,
        summary: { planned: 0, unscheduled: 0 },
        assignments: [], unscheduled: [], warnings,
        untimed: listed.map((m) => describe(m.id)),
      },
    }
  }

  const result = planSchedule({
    matches: scheduleMatches,
    athletesByRegistrationId,
    courts: body.courts,
    startAt: new Date(body.startAt),
    matchMinutes: body.matchMinutes,
    restMinutes: body.restMinutes,
    reschedule: body.reschedule,
    dayStartsAt: body.dayStartsAt,
    dayEndsAt: body.dayEndsAt,
    utcOffsetMinutes: utcOffsetMinutesFromIso(body.startAt),
    durationOf,
    breaks: body.breaks.map((b) => ({ startMin: parseTimeOfDay(b.start)!, endMin: parseTimeOfDay(b.end)! })),
    courtsOf,
    notBefore,
    // Fim do dia de `startAt` (no fuso dele).
    ...(body.singleDay ? { notAfter: startDayMs + 86_400_000 } : {}),
    ...(only ? { only } : {}),
  })

  if (!body.dryRun) {
    // A agenda grava só o horário estimado; a quadra vem quando a mesa chama a partida (routes/courts.ts).
    const now = new Date()
    // Chave do gancho: grava só as partidas dela (o plano considera o torneio inteiro).
    const written = onlyDrawId === undefined
      ? result.assignments
      : result.assignments.filter((a) => matchById.get(a.matchId)!.drawId === onlyDrawId)
    for (const a of written) {
      await ex.update(matches)
        .set({ scheduledAt: a.scheduledAt, plannedCourt: a.courtNumber, updatedAt: now })
        .where(eq(matches.id, a.matchId))
    }
    if (recordParams) {
      // Mesmo formato de `params` da resposta, sem o que não é configuração (dryRun, reschedule).
      const { dryRun: _dryRun, reschedule: _reschedule, ...storedParams } = body
      await ex.update(tournaments).set({ lastScheduleParams: storedParams }).where(eq(tournaments.id, tournamentId))
    }
  }

  const { dryRun, ...params } = body
  return {
    ok: true,
    payload: {
      dryRun,
      applied: !dryRun,
      params,
      summary: { planned: result.assignments.length, unscheduled: result.unscheduled.length },
      assignments: result.assignments.map((a) => ({
        ...describe(a.matchId),
        courtNumber: a.courtNumber,
        scheduledAt: a.scheduledAt.toISOString(),
      })),
      unscheduled: result.unscheduled.map((u) => ({ ...describe(u.matchId), reason: u.reason })),
      warnings: result.warnings,
    },
  }
}

/**
 * `startAt` do gancho da eliminatória: o maior entre o `startAt` salvo e agora, no mesmo deslocamento
 * (o schema aceita ISO com `Z` ou `±HH:mm`, e a janela diária lê esse deslocamento).
 */
export function startAtNotBefore(startAt: string, now: Date): string {
  const offset = utcOffsetMinutesFromIso(startAt)
  const instant = Math.max(new Date(startAt).getTime(), now.getTime())
  const local = new Date(instant + offset * 60_000).toISOString().slice(0, 19)
  const abs = Math.abs(offset)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${local}${offset < 0 ? '-' : '+'}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`
}

export type ClearOutcome =
  | { ok: true; payload: { cleared: number; skipped: number } }
  | { ok: false; status: 404 | 409; error: string; code: string }

/**
 * Remove horário e quadra das partidas pendentes pedidas. Id de outro torneio, inexistente ou de partida
 * ao vivo/encerrada não é alterado e conta em `skipped`. Trava o torneio, como a agenda automática.
 */
export async function clearSchedule(ex: Executor, tournamentId: string, matchIds: readonly string[]): Promise<ClearOutcome> {
  const [tournament] = await ex.select().from(tournaments)
    .where(and(eq(tournaments.id, tournamentId), isNull(tournaments.deletedAt)))
    .for('update')
  if (!tournament) return { ok: false, status: 404, error: 'Tournament not found', code: 'TOURNAMENT_NOT_FOUND' }
  if (tournament.status === 'completed' || tournament.status === 'cancelled') {
    return { ok: false, status: 409, code: 'TOURNAMENT_LOCKED', error: tournament.status === 'completed'
      ? 'O torneio está encerrado. Reabra-o para alterar a agenda.'
      : 'O torneio está cancelado e não aceita alterações na agenda.' }
  }

  const unique = [...new Set(matchIds)]
  const owned = await ex.select({ id: matches.id }).from(matches)
    .innerJoin(draws, eq(draws.id, matches.drawId))
    .innerJoin(tournamentCategories, eq(tournamentCategories.id, draws.categoryId))
    .where(and(inArray(matches.id, unique), eq(tournamentCategories.tournamentId, tournamentId)))
  const cleared = owned.length
    ? await ex.update(matches)
      .set({ scheduledAt: null, courtNumber: null, plannedCourt: null, updatedAt: new Date() })
      .where(and(inArray(matches.id, owned.map((m) => m.id)), eq(matches.status, 'pending')))
      .returning({ id: matches.id })
    : []
  return { ok: true, payload: { cleared: cleared.length, skipped: unique.length - cleared.length } }
}
