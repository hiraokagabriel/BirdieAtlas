import { and, asc, eq, inArray, isNotNull, isNull } from 'drizzle-orm'
import { db } from '../db/index.js'
import { selectRegistrations, type ResolvedRegistration } from '../db/registrations.js'
import { athletes, draws, matches, matchResults, tournamentCategories, tournamentRegistrations } from '../db/schema.js'
import { getSlotForPosition } from '../domain/bracket.js'
import { isDoublesDiscipline } from '../domain/eligibility.js'
import { isDrawFinished } from '../domain/groups.js'
import { computeDrawPlacements, type PlacementSet } from '../domain/placements.js'
import {
  planQualifierFill,
  type QualifierAction,
  type QualifierPlacementInfo,
  type QualifierSlotInput,
} from '../domain/qualifier-slots.js'

// Mantém as vagas de outra categoria em dia com a origem. Chamado dentro da transação que mudou um resultado
// da origem: preenche, desfaz ou marca bye nas vagas do destino e ajusta a chave do destino quando há uma.

type Executor = Pick<typeof db, 'select' | 'insert' | 'update' | 'delete'>
type Match = typeof matches.$inferSelect
type Category = typeof tournamentCategories.$inferSelect
type VoidAction = Extract<QualifierAction, { type: 'void' }>

async function oldestDraw(ex: Executor, categoryId: string) {
  const [draw] = await ex.select().from(draws).where(eq(draws.categoryId, categoryId))
    .orderBy(asc(draws.generatedAt), asc(draws.id)).limit(1)
  return draw
}

async function athleteNames(ex: Executor, ids: string[]): Promise<Map<string, string>> {
  if (!ids.length) return new Map()
  const rows = await ex.select({ id: athletes.id, name: athletes.name }).from(athletes).where(inArray(athletes.id, ids))
  return new Map(rows.map((r) => [r.id, r.name]))
}

/** Partidas da primeira fase em que a inscrição joga. Uma vaga aparece em uma, ou mais se avançou por bye. */
const playsIn = (m: Match, registrationId: string) => m.registration1Id === registrationId || m.registration2Id === registrationId

/** A partida da vaga na primeira fase: a de rodada mais alta (a rodada 1 é a final). */
function firstPhaseMatch(drawMatches: Match[], registrationId: string): Match | undefined {
  let found: Match | undefined
  for (const m of drawMatches) {
    if (playsIn(m, registrationId) && (!found || m.round > found.round)) found = m
  }
  return found
}

function athleteIdsOf(reg: ResolvedRegistration): string[] {
  return reg.athlete2Id ? [reg.athleteId, reg.athlete2Id] : [reg.athleteId]
}

/** Estado da origem: terminou? e, se sim, a colocação de cada inscrição (empate vira `tied`). */
async function originState(ex: Executor, source: Category): Promise<{ originFinished: boolean; placements: QualifierPlacementInfo[] }> {
  const draw = await oldestDraw(ex, source.id)
  if (!draw) return { originFinished: false, placements: [] }
  const drawMatches = await ex.select().from(matches).where(eq(matches.drawId, draw.id))
  if (!isDrawFinished(source.drawType, drawMatches, draw.config)) return { originFinished: false, placements: [] }

  const setRows = drawMatches.length
    ? await ex.select().from(matchResults).where(inArray(matchResults.matchId, drawMatches.map((m) => m.id)))
    : []
  const setsByMatchId = new Map<string, PlacementSet[]>()
  for (const row of setRows) {
    setsByMatchId.set(row.matchId, [...(setsByMatchId.get(row.matchId) ?? []), { score1: row.score1, score2: row.score2 }])
  }
  const placementByReg = computeDrawPlacements(source.drawType, drawMatches, setsByMatchId, source.drawConfig?.tiebreak)

  const regs = new Map((await selectRegistrations(eq(tournamentRegistrations.categoryId, source.id), { executor: ex })).map((r) => [r.id, r]))
  const names = await athleteNames(ex, [...regs.values()].flatMap(athleteIdsOf))

  const regsByPlacement = new Map<number, string[]>()
  for (const [regId, placement] of placementByReg) {
    regsByPlacement.set(placement, [...(regsByPlacement.get(placement) ?? []), regId])
  }
  const placements: QualifierPlacementInfo[] = []
  for (const [placement, regIds] of regsByPlacement) {
    const reg = regs.get(regIds[0])
    if (!reg) continue
    const participantName = reg.athlete2Id
      ? `${names.get(reg.athleteId) ?? ''} / ${names.get(reg.athlete2Id) ?? ''}`
      : (names.get(reg.athleteId) ?? '')
    placements.push({
      placement,
      tied: regIds.length > 1,
      athleteId: reg.pairId ? null : reg.athleteId,
      pairId: reg.pairId,
      athleteIds: athleteIdsOf(reg),
      participantName,
    })
  }
  return { originFinished: true, placements }
}

function voidNote(action: VoidAction): string {
  if (action.reason === 'placement_undefined') return 'colocação não definida.'
  return `${action.participantName ?? 'o colocado'} já está inscrito nesta categoria.`
}

/** Tira a vaga da primeira fase: o adversário passa direto (W.O.), como um bye, e avança na chave. */
async function voidInDraw(ex: Executor, match: Match, registrationId: string): Promise<void> {
  const side = match.registration1Id === registrationId ? 'registration1Id' : 'registration2Id'
  const opponentId = side === 'registration1Id' ? match.registration2Id : match.registration1Id
  // Vaga é sempre pareada com um inscrito real na primeira fase (ver placeQualifierSlots): sem adversário é bug.
  if (!opponentId) throw new Error(`Vaga ${registrationId} sem adversário na primeira fase (invariante violada).`)
  await ex.update(matches)
    .set({ [side]: null, status: 'walkover', courtNumber: null, updatedAt: new Date() })
    .where(eq(matches.id, match.id))
  if (match.nextMatchId) {
    await ex.update(matches)
      .set({ [getSlotForPosition(match.position)]: opponentId, updatedAt: new Date() })
      .where(eq(matches.id, match.nextMatchId))
  }
}

async function applyAction(ex: Executor, action: QualifierAction, drawMatches: Match[]): Promise<void> {
  if (action.type === 'unfill') {
    await ex.update(tournamentRegistrations)
      .set({ athleteId: null, pairId: null, checkedInAt: null, updatedAt: new Date() })
      .where(eq(tournamentRegistrations.id, action.registrationId))
    // A vaga some da partida: a quadra reservada para ela não pode ficar presa numa partida sem a vaga.
    const match = firstPhaseMatch(drawMatches, action.registrationId)
    if (match?.status === 'pending') {
      await ex.update(matches).set({ courtNumber: null, updatedAt: new Date() }).where(eq(matches.id, match.id))
    }
    return
  }
  if (action.type === 'reopen') {
    await ex.update(tournamentRegistrations)
      .set({ status: 'approved', notes: null, updatedAt: new Date() })
      .where(eq(tournamentRegistrations.id, action.registrationId))
    return
  }
  if (action.type === 'fill') {
    await ex.update(tournamentRegistrations)
      .set({ athleteId: action.athleteId ?? null, pairId: action.pairId ?? null, status: 'approved', notes: null, updatedAt: new Date() })
      .where(eq(tournamentRegistrations.id, action.registrationId))
    return
  }
  await ex.update(tournamentRegistrations)
    .set({ athleteId: null, pairId: null, status: 'rejected', notes: voidNote(action), checkedInAt: null, updatedAt: new Date() })
    .where(eq(tournamentRegistrations.id, action.registrationId))
  const match = firstPhaseMatch(drawMatches, action.registrationId)
  if (match) await voidInDraw(ex, match, action.registrationId)
}

/** Ajusta as vagas de um destino. Devolve `true` quando mudou algo (a chave do destino pode ter mudado). */
async function syncDestination(
  ex: Executor,
  destinationId: string,
  ctx: { isDoubles: boolean; originFinished: boolean; placements: QualifierPlacementInfo[] },
): Promise<boolean> {
  const slotRows = await ex.select().from(tournamentRegistrations)
    .where(and(eq(tournamentRegistrations.categoryId, destinationId), isNull(tournamentRegistrations.deletedAt), isNotNull(tournamentRegistrations.qualifierPlacement)))
    .orderBy(asc(tournamentRegistrations.qualifierPlacement), asc(tournamentRegistrations.id))
  if (!slotRows.length) return false

  const draw = await oldestDraw(ex, destinationId)
  // Trava as partidas do destino: o sorteio e os resultados não mudam enquanto as vagas são ajustadas.
  const drawMatches = draw ? await ex.select().from(matches).where(eq(matches.drawId, draw.id)).for('update') : []

  // Atletas já inscritos no destino (fora das vagas): quem já está na categoria não pode ocupar a vaga.
  const regular = await selectRegistrations(
    and(eq(tournamentRegistrations.categoryId, destinationId), isNull(tournamentRegistrations.qualifierPlacement)),
    { executor: ex },
  )
  const taken = new Set(regular.filter((r) => r.status !== 'rejected').flatMap(athleteIdsOf))

  const slots = slotRows.flatMap((slot): QualifierSlotInput[] => {
    if (slot.qualifierPlacement === null) return []
    const filledWith = slot.athleteId ?? slot.pairId
    const state: QualifierSlotInput['state'] = filledWith ? 'filled' : slot.status === 'rejected' ? 'void' : 'open'
    // Preenchida trava quando alguma partida da vaga já começou; bye trava quando o destino já tem chave.
    const locked = state === 'filled'
      ? drawMatches.some((m) => playsIn(m, slot.id) && m.status !== 'pending')
      : state === 'void' ? draw !== undefined : false
    return [{ registrationId: slot.id, categoryId: destinationId, placement: slot.qualifierPlacement, state, filledWith, locked }]
  })

  const actions = planQualifierFill({
    originFinished: ctx.originFinished,
    isDoubles: ctx.isDoubles,
    placements: ctx.placements,
    slots,
    takenAthleteIdsByCategory: new Map([[destinationId, taken]]),
  })
  for (const action of actions) await applyAction(ex, action, drawMatches)
  return actions.length > 0
}

/**
 * Reflete o estado atual da categoria de origem nas vagas das categorias que a recebem. Deve rodar na transação
 * que mudou um resultado da origem. Se um destino mudou e também é origem de outra categoria, segue a cadeia.
 */
export async function syncQualifierSlots(ex: Executor, sourceCategoryId: string): Promise<void> {
  // Ordem de travas, igual em todo caminho (PATCH de categoria também): origem primeiro, depois destinos por id.
  const [source] = await ex.select().from(tournamentCategories).where(eq(tournamentCategories.id, sourceCategoryId)).for('update')
  if (!source) return
  const destinations = await ex.select({ id: tournamentCategories.id }).from(tournamentCategories)
    .where(and(eq(tournamentCategories.qualifierSourceCategoryId, sourceCategoryId), isNull(tournamentCategories.deletedAt)))
    .orderBy(asc(tournamentCategories.id))
    .for('update', { of: tournamentCategories })
  if (!destinations.length) return

  const origin = await originState(ex, source)
  const isDoubles = isDoublesDiscipline(source.discipline)

  for (const destination of destinations) {
    const changed = await syncDestination(ex, destination.id, { isDoubles, ...origin })
    if (changed) await syncQualifierSlots(ex, destination.id)
  }
}
