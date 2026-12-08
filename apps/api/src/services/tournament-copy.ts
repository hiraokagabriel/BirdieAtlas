import { randomUUID } from 'node:crypto'
import { and, desc, eq, inArray, isNull } from 'drizzle-orm'
import type { db } from '../db/index.js'
import {
  draws, matchLiveStates, matchResults, matches, tournamentCategories, tournamentRegistrations, tournamentSnapshots, tournaments,
} from '../db/schema.js'
import {
  copySlug, orderCategories, remapSnapshot, reviveDates, snapshotCounts, SNAPSHOT_TOURNAMENT_FIELDS, SNAPSHOT_VERSION,
  type SnapshotCounts, type TournamentSnapshot,
} from '../domain/tournament-snapshot.js'

// Pontos de restauração, cópia de torneio e importação de uma cópia para o original. Tudo roda numa transação do
// chamador. Atletas, duplas e clubes são compartilhados (não são copiados); as chaves e partidas são apagadas e
// regravadas, como já acontece num novo sorteio. Categorias e inscrições seguem a regra de soft delete.

export type Tx = Pick<typeof db, 'select' | 'insert' | 'update' | 'delete'>
type Row = Record<string, unknown> & { id: string }

export const SNAPSHOT_LIMIT = 50
const CHUNK = 200

export type CopyOutcome<T> = { ok: true; value: T } | { ok: false; status: 404 | 409; code: string; error: string }
const fail = (status: 404 | 409, code: string, error: string): Extract<CopyOutcome<never>, { ok: false }> => ({ ok: false, status, code, error })

const json = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T

async function lockTournament(tx: Tx, id: string) {
  const [tournament] = await tx.select().from(tournaments).where(and(eq(tournaments.id, id), isNull(tournaments.deletedAt))).for('update')
  return tournament
}

/** Retrato do torneio agora (só categorias e inscrições não excluídas). */
export async function captureSnapshot(tx: Tx, tournamentId: string): Promise<TournamentSnapshot | null> {
  const [tournament] = await tx.select().from(tournaments).where(eq(tournaments.id, tournamentId))
  if (!tournament) return null
  const categories = await tx.select().from(tournamentCategories).where(and(eq(tournamentCategories.tournamentId, tournamentId), isNull(tournamentCategories.deletedAt)))
  const categoryIds = categories.map((c) => c.id)
  const registrations = categoryIds.length
    ? await tx.select().from(tournamentRegistrations).where(and(inArray(tournamentRegistrations.categoryId, categoryIds), isNull(tournamentRegistrations.deletedAt)))
    : []
  const drawRows = categoryIds.length ? await tx.select().from(draws).where(inArray(draws.categoryId, categoryIds)) : []
  const drawIds = drawRows.map((d) => d.id)
  const matchRows = drawIds.length ? await tx.select().from(matches).where(inArray(matches.drawId, drawIds)) : []
  const matchIds = matchRows.map((m) => m.id)
  const results = matchIds.length ? await tx.select().from(matchResults).where(inArray(matchResults.matchId, matchIds)) : []
  const fields = Object.fromEntries(SNAPSHOT_TOURNAMENT_FIELDS.map((key) => [key, tournament[key]]))
  return json({
    version: SNAPSHOT_VERSION, takenAt: new Date().toISOString(), tournament: fields,
    categories, registrations, draws: drawRows, matches: matchRows, results,
  }) as TournamentSnapshot
}

/** Apaga chaves, partidas, resultados e placares ao vivo do torneio (como um novo sorteio faz). */
async function clearBrackets(tx: Tx, tournamentId: string) {
  const categoryIds = (await tx.select({ id: tournamentCategories.id }).from(tournamentCategories).where(eq(tournamentCategories.tournamentId, tournamentId))).map((c) => c.id)
  if (categoryIds.length === 0) return
  const drawIds = (await tx.select({ id: draws.id }).from(draws).where(inArray(draws.categoryId, categoryIds))).map((d) => d.id)
  if (drawIds.length === 0) return
  const matchIds = (await tx.select({ id: matches.id }).from(matches).where(inArray(matches.drawId, drawIds))).map((m) => m.id)
  for (let i = 0; i < matchIds.length; i += 1000) {
    const part = matchIds.slice(i, i + 1000)
    await tx.delete(matchLiveStates).where(inArray(matchLiveStates.matchId, part))
    await tx.delete(matchResults).where(inArray(matchResults.matchId, part))
  }
  await tx.delete(matches).where(inArray(matches.drawId, drawIds))
  await tx.delete(draws).where(inArray(draws.id, drawIds))
}

async function insertChunks<T extends Row>(rows: readonly T[], write: (part: T[]) => Promise<unknown>) {
  for (let i = 0; i < rows.length; i += CHUNK) await write(rows.slice(i, i + CHUNK) as T[])
}

/** Grava as linhas no torneio. `upsert`: categorias e inscrições com o mesmo id são atualizadas (restauração). */
async function writeRows(
  tx: Tx, tournamentId: string,
  rows: { categories: Row[]; registrations: Row[]; draws: Row[]; matches: Row[]; results: Row[] },
  upsert: boolean,
) {
  const now = new Date()
  const revive = (r: Row): Row => reviveDates(r)
  const categories = orderCategories(rows.categories).map((r) => ({ ...revive(r), tournamentId }) as unknown as typeof tournamentCategories.$inferInsert)
  // Uma por vez: a categoria de origem das vagas precisa existir antes das que dependem dela.
  for (const category of categories) {
    if (upsert) {
      await tx.insert(tournamentCategories).values(category).onConflictDoUpdate({ target: tournamentCategories.id, set: { ...category, id: undefined, deletedAt: null, updatedAt: now } })
    } else await tx.insert(tournamentCategories).values(category)
  }
  const registrations = rows.registrations.map((r) => revive(r) as unknown as typeof tournamentRegistrations.$inferInsert)
  for (const registration of registrations) {
    if (upsert) {
      await tx.insert(tournamentRegistrations).values(registration).onConflictDoUpdate({ target: tournamentRegistrations.id, set: { ...registration, id: undefined, deletedAt: null, updatedAt: now } })
    } else await tx.insert(tournamentRegistrations).values(registration)
  }
  await insertChunks(rows.draws, (part) => tx.insert(draws).values(part.map((r) => revive(r) as unknown as typeof draws.$inferInsert)))
  await insertChunks(rows.matches, (part) => tx.insert(matches).values(part.map((r) => revive(r) as unknown as typeof matches.$inferInsert)))
  await insertChunks(rows.results, (part) => tx.insert(matchResults).values(part.map((r) => revive(r) as unknown as typeof matchResults.$inferInsert)))
}

async function applyTournamentFields(tx: Tx, tournamentId: string, snapshot: TournamentSnapshot) {
  const fields = reviveDates(snapshot.tournament as Record<string, unknown>) as Partial<typeof tournaments.$inferInsert>
  await tx.update(tournaments).set({ ...fields, updatedAt: new Date() }).where(eq(tournaments.id, tournamentId))
}

function blocked(t: typeof tournaments.$inferSelect): Extract<CopyOutcome<never>, { ok: false }> | null {
  if (t.status === 'completed' || t.status === 'cancelled') return fail(409, 'TOURNAMENT_LOCKED', 'O torneio está encerrado ou cancelado. Reabra-o antes.')
  if (t.pointsAwarded) return fail(409, 'POINTS_ALREADY_AWARDED', 'Os pontos deste torneio já foram distribuídos: não dá para trocar a chave e os resultados.')
  return null
}

const stamp = (date: Date) => date.toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })

export interface SnapshotView { id: string; label: string; kind: string; createdAt: Date; counts: SnapshotCounts }

export async function listSnapshots(tx: Tx, tournamentId: string): Promise<SnapshotView[]> {
  const rows = await tx.select().from(tournamentSnapshots)
    .where(and(eq(tournamentSnapshots.tournamentId, tournamentId), isNull(tournamentSnapshots.deletedAt)))
    .orderBy(desc(tournamentSnapshots.createdAt)).limit(SNAPSHOT_LIMIT)
  return rows.map((r) => ({ id: r.id, label: r.label, kind: r.kind, createdAt: r.createdAt, counts: snapshotCounts(r.data as TournamentSnapshot) }))
}

async function saveSnapshot(tx: Tx, tournamentId: string, label: string, kind: 'manual' | 'auto'): Promise<SnapshotView | null> {
  const data = await captureSnapshot(tx, tournamentId)
  if (!data) return null
  const [row] = await tx.insert(tournamentSnapshots).values({ id: randomUUID(), tournamentId, label, kind, data }).returning()
  return row ? { id: row.id, label: row.label, kind: row.kind, createdAt: row.createdAt, counts: snapshotCounts(data) } : null
}

export async function createSnapshot(tx: Tx, tournamentId: string, label?: string): Promise<CopyOutcome<SnapshotView>> {
  const tournament = await lockTournament(tx, tournamentId)
  if (!tournament) return fail(404, 'TOURNAMENT_NOT_FOUND', 'Tournament not found')
  const existing = await tx.select({ id: tournamentSnapshots.id }).from(tournamentSnapshots)
    .where(and(eq(tournamentSnapshots.tournamentId, tournamentId), isNull(tournamentSnapshots.deletedAt)))
  if (existing.length >= SNAPSHOT_LIMIT) return fail(409, 'SNAPSHOT_LIMIT', `O torneio já tem ${SNAPSHOT_LIMIT} pontos de restauração. Exclua algum antes.`)
  const view = await saveSnapshot(tx, tournamentId, label?.trim() || `Ponto de restauração de ${stamp(new Date())}`, 'manual')
  return view ? { ok: true, value: view } : fail(404, 'TOURNAMENT_NOT_FOUND', 'Tournament not found')
}

export async function deleteSnapshot(tx: Tx, tournamentId: string, snapshotId: string): Promise<CopyOutcome<null>> {
  const rows = await tx.update(tournamentSnapshots).set({ deletedAt: new Date() })
    .where(and(eq(tournamentSnapshots.id, snapshotId), eq(tournamentSnapshots.tournamentId, tournamentId), isNull(tournamentSnapshots.deletedAt)))
    .returning({ id: tournamentSnapshots.id })
  return rows.length ? { ok: true, value: null } : fail(404, 'SNAPSHOT_NOT_FOUND', 'Ponto de restauração não encontrado.')
}

/** Volta o torneio ao estado do ponto. Antes, guarda o estado atual como ponto automático. */
export async function restoreSnapshot(tx: Tx, tournamentId: string, snapshotId: string): Promise<CopyOutcome<{ backupId: string | null; counts: SnapshotCounts }>> {
  const tournament = await lockTournament(tx, tournamentId)
  if (!tournament) return fail(404, 'TOURNAMENT_NOT_FOUND', 'Tournament not found')
  const [saved] = await tx.select().from(tournamentSnapshots)
    .where(and(eq(tournamentSnapshots.id, snapshotId), eq(tournamentSnapshots.tournamentId, tournamentId), isNull(tournamentSnapshots.deletedAt)))
  if (!saved) return fail(404, 'SNAPSHOT_NOT_FOUND', 'Ponto de restauração não encontrado.')
  const refusal = blocked(tournament)
  if (refusal) return refusal
  const snapshot = saved.data as TournamentSnapshot

  const backup = await saveSnapshot(tx, tournamentId, `Antes de restaurar «${saved.label}» (${stamp(new Date())})`, 'auto')
  await clearBrackets(tx, tournamentId)
  const keepCategories = new Set(snapshot.categories.map((c) => c.id))
  const keepRegistrations = new Set(snapshot.registrations.map((r) => r.id))
  const now = new Date()
  const currentCategories = await tx.select({ id: tournamentCategories.id }).from(tournamentCategories)
    .where(and(eq(tournamentCategories.tournamentId, tournamentId), isNull(tournamentCategories.deletedAt)))
  const dropCategories = currentCategories.map((c) => c.id).filter((id) => !keepCategories.has(id))
  const currentRegistrations = currentCategories.length
    ? await tx.select({ id: tournamentRegistrations.id }).from(tournamentRegistrations)
      .where(and(inArray(tournamentRegistrations.categoryId, currentCategories.map((c) => c.id)), isNull(tournamentRegistrations.deletedAt)))
    : []
  const dropRegistrations = currentRegistrations.map((r) => r.id).filter((id) => !keepRegistrations.has(id))
  // Inscrições primeiro: liberam o índice único (categoria + atleta) antes de as do ponto voltarem.
  if (dropRegistrations.length) await tx.update(tournamentRegistrations).set({ deletedAt: now, updatedAt: now }).where(inArray(tournamentRegistrations.id, dropRegistrations))
  if (dropCategories.length) await tx.update(tournamentCategories).set({ deletedAt: now, updatedAt: now }).where(inArray(tournamentCategories.id, dropCategories))
  await writeRows(tx, tournamentId, snapshot, true)
  await applyTournamentFields(tx, tournamentId, snapshot)
  return { ok: true, value: { backupId: backup?.id ?? null, counts: snapshotCounts(snapshot) } }
}

/** Troca o conteúdo do torneio pelo do retrato, com ids novos; categorias e inscrições antigas são excluídas (soft delete). */
async function replaceContent(tx: Tx, tournamentId: string, snapshot: TournamentSnapshot) {
  await clearBrackets(tx, tournamentId)
  const now = new Date()
  const categoryIds = (await tx.select({ id: tournamentCategories.id }).from(tournamentCategories)
    .where(and(eq(tournamentCategories.tournamentId, tournamentId), isNull(tournamentCategories.deletedAt)))).map((c) => c.id)
  if (categoryIds.length) {
    await tx.update(tournamentRegistrations).set({ deletedAt: now, updatedAt: now })
      .where(and(inArray(tournamentRegistrations.categoryId, categoryIds), isNull(tournamentRegistrations.deletedAt)))
    await tx.update(tournamentCategories).set({ deletedAt: now, updatedAt: now }).where(inArray(tournamentCategories.id, categoryIds))
  }
  await writeRows(tx, tournamentId, remapSnapshot(snapshot, randomUUID), false)
  await applyTournamentFields(tx, tournamentId, snapshot)
}

/** Cria um torneio novo com os mesmos dados, oculto do público e independente do original. */
export async function duplicateTournament(tx: Tx, sourceId: string, name?: string): Promise<CopyOutcome<{ id: string; slug: string; name: string }>> {
  const [source] = await tx.select().from(tournaments).where(and(eq(tournaments.id, sourceId), isNull(tournaments.deletedAt))).for('update')
  if (!source) return fail(404, 'TOURNAMENT_NOT_FOUND', 'Tournament not found')
  const snapshot = await captureSnapshot(tx, sourceId)
  if (!snapshot) return fail(404, 'TOURNAMENT_NOT_FOUND', 'Tournament not found')
  const slugs = new Set((await tx.select({ slug: tournaments.slug }).from(tournaments).where(and(eq(tournaments.tenantId, source.tenantId), isNull(tournaments.deletedAt)))).map((t) => t.slug))
  const id = randomUUID()
  const copyName = name?.trim() || `${source.name} (cópia)`
  const slug = copySlug(source.slug, slugs)
  const created = new Date()
  await tx.insert(tournaments).values({ ...source, id, name: copyName, slug, hidden: true, createdAt: created, updatedAt: created })
  await writeRows(tx, id, remapSnapshot(snapshot, randomUUID), false)
  return { ok: true, value: { id, slug, name: copyName } }
}

/** Importa para o torneio `targetId` os dados do torneio `sourceId` (em geral uma cópia de teste). */
export async function importFromTournament(tx: Tx, targetId: string, sourceId: string): Promise<CopyOutcome<{ backupId: string | null; counts: SnapshotCounts }>> {
  if (targetId === sourceId) return fail(409, 'SAME_TOURNAMENT', 'Escolha outro torneio como origem.')
  const target = await lockTournament(tx, targetId)
  if (!target) return fail(404, 'TOURNAMENT_NOT_FOUND', 'Tournament not found')
  const [source] = await tx.select({ id: tournaments.id, tenantId: tournaments.tenantId, name: tournaments.name }).from(tournaments)
    .where(and(eq(tournaments.id, sourceId), isNull(tournaments.deletedAt)))
  if (!source || source.tenantId !== target.tenantId) return fail(404, 'SOURCE_NOT_FOUND', 'Torneio de origem não encontrado.')
  const refusal = blocked(target)
  if (refusal) return refusal
  const snapshot = await captureSnapshot(tx, sourceId)
  if (!snapshot) return fail(404, 'SOURCE_NOT_FOUND', 'Torneio de origem não encontrado.')
  const backup = await saveSnapshot(tx, targetId, `Antes de importar de «${source.name}» (${stamp(new Date())})`, 'auto')
  await replaceContent(tx, targetId, snapshot)
  return { ok: true, value: { backupId: backup?.id ?? null, counts: snapshotCounts(snapshot) } }
}
