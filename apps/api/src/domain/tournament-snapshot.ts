// Retrato do torneio para pontos de restauração e cópias. Regras puras; a leitura e a gravação ficam em
// services/tournament-copy.ts. Ver ESPECIFICACAO_COMPLETA.md, "Pontos de restauração e cópia de torneio".

type Row = Record<string, unknown> & { id: string }

export const SNAPSHOT_VERSION = 1

/** Campos do torneio que o retrato guarda (nome, endereço e vínculos com o perfil ficam de fora). */
export const SNAPSHOT_TOURNAMENT_FIELDS = [
  'status', 'level', 'kind', 'startDate', 'endDate', 'location', 'city', 'state', 'registrationDeadline', 'courtCount', 'lastScheduleParams',
] as const

export interface TournamentSnapshot {
  version: typeof SNAPSHOT_VERSION
  takenAt: string
  tournament: Record<string, unknown>
  categories: Row[]
  registrations: Row[]
  draws: Row[]
  matches: Row[]
  results: Row[]
}

export interface SnapshotCounts { categories: number; registrations: number; matches: number; results: number }

export function snapshotCounts(s: TournamentSnapshot): SnapshotCounts {
  return { categories: s.categories.length, registrations: s.registrations.length, matches: s.matches.length, results: s.results.length }
}

/** JSON devolve datas como texto: as colunas `...At` voltam a ser `Date`. */
export function reviveDates<T extends Record<string, unknown>>(row: T): T {
  const out: Record<string, unknown> = { ...row }
  for (const [key, value] of Object.entries(out)) {
    if (typeof value === 'string' && key.endsWith('At')) out[key] = new Date(value)
  }
  return out as T
}

/** Categorias com a de origem das vagas (`qualifierSourceCategoryId`) antes das que dependem dela. */
export function orderCategories(rows: readonly Row[]): Row[] {
  const ids = new Set(rows.map((r) => r.id))
  const done = new Set<string>()
  const out: Row[] = []
  let pending = [...rows]
  while (pending.length > 0) {
    const ready = pending.filter((r) => {
      const source = r['qualifierSourceCategoryId']
      return typeof source !== 'string' || !ids.has(source) || done.has(source)
    })
    // Ciclo (não deveria existir): grava o que sobrou na ordem em que está.
    const batch = ready.length > 0 ? ready : pending
    for (const r of batch) { out.push(r); done.add(r.id) }
    pending = pending.filter((r) => !done.has(r.id))
  }
  return out
}

export interface RemappedRows {
  categories: Row[]
  registrations: Row[]
  draws: Row[]
  matches: Row[]
  results: Row[]
  /** id antigo → id novo (categorias, inscrições, chaves, partidas e resultados). */
  ids: Map<string, string>
}

/** Dá id novo a todas as linhas e acerta as referências entre elas (atletas e duplas continuam os mesmos). */
export function remapSnapshot(snapshot: TournamentSnapshot, newId: () => string): RemappedRows {
  const ids = new Map<string, string>()
  const all = [...snapshot.categories, ...snapshot.registrations, ...snapshot.draws, ...snapshot.matches, ...snapshot.results]
  for (const row of all) ids.set(row.id, newId())
  const map = (value: unknown): unknown => (typeof value === 'string' ? ids.get(value) ?? value : value)
  const mapRows = (rows: readonly Row[], refs: readonly string[]): Row[] =>
    rows.map((row) => {
      const next: Row = { ...row, id: ids.get(row.id)! }
      for (const ref of refs) if (ref in next) next[ref] = map(next[ref])
      return next
    })
  return {
    categories: mapRows(snapshot.categories, ['qualifierSourceCategoryId']),
    registrations: mapRows(snapshot.registrations, ['categoryId']),
    draws: mapRows(snapshot.draws, ['categoryId']),
    matches: mapRows(snapshot.matches, ['drawId', 'registration1Id', 'registration2Id', 'nextMatchId', 'loserNextMatchId']),
    results: mapRows(snapshot.results, ['matchId']),
    ids,
  }
}

/** Slug livre para a cópia: "slug-copia", "slug-copia-2"... */
export function copySlug(slug: string, taken: ReadonlySet<string>): string {
  const base = `${slug}-copia`
  if (!taken.has(base)) return base
  for (let n = 2; ; n++) if (!taken.has(`${base}-${n}`)) return `${base}-${n}`
}
