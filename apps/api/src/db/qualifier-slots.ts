import { alias } from 'drizzle-orm/pg-core'
import { and, asc, eq, inArray, isNotNull, isNull, ne } from 'drizzle-orm'
import { isFeminineDiscipline, qualifierLabel } from '@birdie-atlas/validators'
import { db } from './index.js'
import { tournamentCategories, tournamentRegistrations } from './schema.js'

/** `db` ou uma transação. */
type Reader = Pick<typeof db, 'select'>

/** Vaga em aberto: reservada para colocado de outra categoria, ainda sem atleta nem dupla, não recusada. */
const openSlot = (categoryId?: string) => and(
  categoryId ? eq(tournamentRegistrations.categoryId, categoryId) : undefined,
  isNull(tournamentRegistrations.deletedAt),
  isNotNull(tournamentRegistrations.qualifierPlacement),
  isNull(tournamentRegistrations.athleteId),
  isNull(tournamentRegistrations.pairId),
  ne(tournamentRegistrations.status, 'rejected'),
)

/** Das inscrições dadas, as que são vagas em aberto. */
export async function openQualifierSlotIds(ex: Reader, regIds: string[]): Promise<Set<string>> {
  if (!regIds.length) return new Set()
  const rows = await ex.select({ id: tournamentRegistrations.id }).from(tournamentRegistrations)
    .where(and(inArray(tournamentRegistrations.id, regIds), openSlot()))
  return new Set(rows.map((r) => r.id))
}

/** Rótulo de cada vaga (ex.: "Campeão de Simples A"), pelo colocado e pela categoria de origem. */
export async function qualifierLabels(ex: Reader, regIds: string[]): Promise<Map<string, string>> {
  const labels = new Map<string, string>()
  if (!regIds.length) return labels
  const destination = alias(tournamentCategories, 'destination')
  const source = alias(tournamentCategories, 'source')
  const rows = await ex.select({
    id: tournamentRegistrations.id,
    placement: tournamentRegistrations.qualifierPlacement,
    sourceName: source.name,
    discipline: destination.discipline,
  }).from(tournamentRegistrations)
    .innerJoin(destination, eq(destination.id, tournamentRegistrations.categoryId))
    .innerJoin(source, eq(source.id, destination.qualifierSourceCategoryId))
    .where(and(inArray(tournamentRegistrations.id, regIds), isNotNull(tournamentRegistrations.qualifierPlacement)))
  for (const row of rows) {
    if (row.placement === null) continue
    labels.set(row.id, qualifierLabel(row.placement, row.sourceName, isFeminineDiscipline(row.discipline)))
  }
  return labels
}

/** Vagas em aberto da categoria destino, na ordem das colocações. Entram no sorteio como inscritos sem cabeça. */
export async function selectOpenQualifierSlots(ex: Reader, categoryId: string): Promise<{ id: string; seed: null }[]> {
  const rows = await ex.select({ id: tournamentRegistrations.id }).from(tournamentRegistrations)
    .where(openSlot(categoryId))
    .orderBy(asc(tournamentRegistrations.qualifierPlacement), asc(tournamentRegistrations.id))
  return rows.map((r) => ({ id: r.id, seed: null }))
}
