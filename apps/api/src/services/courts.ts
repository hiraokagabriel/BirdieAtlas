import { and, asc, eq, inArray, isNull } from 'drizzle-orm'
import { db } from '../db/index.js'
import { draws, matches, tournamentCategories, tournamentRegistrations } from '../db/schema.js'
import { selectRegistrations } from '../db/registrations.js'
import { openQualifierSlotIds } from '../db/qualifier-slots.js'
import type { CourtMatch } from '../domain/courts.js'

type Reader = Pick<typeof db, 'select'>

export interface CourtsState {
  matches: CourtMatch[]
  courtsByCategory: Map<string, number[] | null>
  athletesByRegistrationId: Map<string, string[]>
}

const FINISHED = new Set(['completed', 'walkover', 'retired'])

/** Partidas do torneio (uma chave por categoria, a mais antiga) e as quadras exclusivas das categorias. */
export async function loadCourtsState(ex: Reader, tournamentId: string, withAthletes: boolean): Promise<CourtsState> {
  const categories = await ex.select({ id: tournamentCategories.id, courts: tournamentCategories.courts }).from(tournamentCategories)
    .where(and(eq(tournamentCategories.tournamentId, tournamentId), isNull(tournamentCategories.deletedAt)))
  const courtsByCategory = new Map(categories.map((c) => [c.id, c.courts && c.courts.length ? c.courts : null]))
  const empty = { matches: [], courtsByCategory, athletesByRegistrationId: new Map<string, string[]>() }
  if (!categories.length) return empty

  const drawRows = await ex.select({ id: draws.id, categoryId: draws.categoryId }).from(draws)
    .where(inArray(draws.categoryId, categories.map((c) => c.id))).orderBy(asc(draws.generatedAt), asc(draws.id))
  const categoryByDraw = new Map<string, string>()
  const seen = new Set<string>()
  for (const d of drawRows) if (!seen.has(d.categoryId)) { seen.add(d.categoryId); categoryByDraw.set(d.id, d.categoryId) }
  if (!categoryByDraw.size) return empty

  const rows = await ex.select().from(matches).where(inArray(matches.drawId, [...categoryByDraw.keys()]))
  // shortcut: o fim da partida é o `updatedAt` da encerrada (uma correção de resultado o adianta); se o rodízio
  // ficar estranho, gravar `finished_at` na partida.
  // Vaga de outra categoria ainda aberta conta como lado vazio: a partida não pode ser chamada nem ocupar quadra.
  const sideIds = [...new Set(rows.flatMap((r) => [r.registration1Id, r.registration2Id]).filter((id): id is string => id !== null))]
  const openSlots = await openQualifierSlotIds(ex, sideIds)
  const side = (id: string | null) => (id !== null && !openSlots.has(id) ? id : null)
  const courtMatches: CourtMatch[] = rows.map((r) => ({
    id: r.id,
    categoryId: categoryByDraw.get(r.drawId) as string,
    status: r.status,
    courtNumber: r.courtNumber,
    registration1Id: side(r.registration1Id),
    registration2Id: side(r.registration2Id),
    finishedAt: FINISHED.has(r.status) ? r.updatedAt : null,
  }))

  const athletesByRegistrationId = new Map<string, string[]>()
  if (withAthletes) {
    const ids = [...new Set(rows.flatMap((r) => [r.registration1Id, r.registration2Id]).filter((id): id is string => id !== null))]
    const regs = ids.length ? await selectRegistrations(inArray(tournamentRegistrations.id, ids), { includeDeleted: true, executor: ex }) : []
    for (const r of regs) athletesByRegistrationId.set(r.id, r.athlete2Id ? [r.athleteId, r.athlete2Id] : [r.athleteId])
  }
  return { matches: courtMatches, courtsByCategory, athletesByRegistrationId }
}
