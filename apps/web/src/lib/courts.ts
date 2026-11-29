// Quadras do torneio e "Chamar partida": lógica pura que espelha apps/api/src/domain/courts.ts.

export type CourtStatus = 'free' | 'called' | 'playing'

/** Uma quadra em `GET /tournaments/:id/courts`. */
export type CourtInfo = {
  courtNumber: number
  status: CourtStatus
  matchId: string | null
  /** ISO: fim da última partida na quadra; `null` se nunca foi usada ou está ocupada. */
  freeSince: string | null
  /** Categorias que reservaram a quadra (vazio: quadra comum). */
  reservedFor: string[]
}

export type CourtsResponse = { courtCount: number | null; courts: CourtInfo[] }

/** Quadras em que a categoria pode jogar: as exclusivas dela, ou as que nenhuma categoria reservou. */
export function allowedCourtNumbers(courts: readonly CourtInfo[], categoryId: string): number[] {
  const own = courts.filter((c) => c.reservedFor.includes(categoryId))
  const pool = own.length > 0 ? own : courts.filter((c) => c.reservedFor.length === 0)
  return pool.map((c) => c.courtNumber).sort((a, b) => a - b)
}

/** Quadras livres e permitidas para a categoria, em ordem de número. */
export function freeCourtsFor(courts: readonly CourtInfo[], categoryId: string): CourtInfo[] {
  const allowed = new Set(allowedCourtNumbers(courts, categoryId))
  return courts.filter((c) => c.status === 'free' && allowed.has(c.courtNumber)).sort((a, b) => a.courtNumber - b.courtNumber)
}

/** Livre há mais tempo (nunca usada vem antes; empate pelo menor número); `null` sem quadra livre. */
export function suggestCourtNumber(free: readonly CourtInfo[]): number | null {
  const since = (c: CourtInfo) => (c.freeSince ? Date.parse(c.freeSince) : Number.NEGATIVE_INFINITY)
  const sorted = [...free].sort((a, b) => since(a) - since(b) || a.courtNumber - b.courtNumber)
  return sorted[0]?.courtNumber ?? null
}

/** "livre há 12 min", "livre há 1 h 05 min"; vazio sem `freeSince`. */
export function freeSinceLabel(freeSince: string | null, now: Date = new Date()): string {
  if (!freeSince) return ''
  const minutes = Math.max(0, Math.floor((now.getTime() - Date.parse(freeSince)) / 60_000))
  if (minutes < 1) return 'livre agora há pouco'
  if (minutes < 60) return `livre há ${minutes} min`
  return `livre há ${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, '0')} min`
}
