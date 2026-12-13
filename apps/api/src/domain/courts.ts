// Quadras do torneio e "Chamar partida". Funções puras: recebem o estado e não tocam no banco.
//
// - O torneio tem as quadras 1..courtCount. Uma categoria pode ter quadras exclusivas: só ela joga nelas,
//   e as demais categorias usam as quadras que nenhuma categoria reservou.
// - Quadra ocupada: partida em andamento ou chamada (pendente com quadra e os dois lados).
// - Quadra sugerida ao chamar: entre as livres permitidas para a categoria, a livre há mais tempo
//   (nunca usada vem antes; empate pelo menor número).

export type CourtMatchStatus = 'pending' | 'in_progress' | 'completed' | 'walkover' | 'retired' | 'cancelled'

export interface CourtMatch {
  id: string
  categoryId: string
  status: CourtMatchStatus
  courtNumber: number | null
  registration1Id: string | null
  registration2Id: string | null
  /** Quando terminou (partidas encerradas); serve para saber há quanto tempo a quadra está livre. */
  finishedAt: Date | null
}

export type CourtStatus = 'free' | 'called' | 'playing'

export interface CourtState {
  courtNumber: number
  status: CourtStatus
  /** Partida chamada ou em andamento na quadra. */
  matchId: string | null
  /** Fim da última partida na quadra; `null` se nunca foi usada ou está ocupada. */
  freeSince: Date | null
  /** Categorias que reservaram a quadra (vazio: quadra comum). */
  reservedFor: string[]
}

export type CourtsByCategory = ReadonlyMap<string, readonly number[] | null>

const isFinished = (s: CourtMatchStatus) => s === 'completed' || s === 'walkover' || s === 'retired'

/** Partida que segura a quadra: em andamento, ou chamada (pendente com quadra e os dois lados). */
export function holdsCourt(m: CourtMatch): boolean {
  return m.courtNumber !== null && (m.status === 'in_progress' || (m.status === 'pending' && !!m.registration1Id && !!m.registration2Id))
}

/** Quadras em que a categoria pode jogar: as exclusivas dela, ou as do torneio que ninguém reservou. */
export function allowedCourts(courtCount: number, categoryId: string, courtsByCategory: CourtsByCategory): number[] {
  const inRange = (courts: readonly number[] | null | undefined) => (courts ?? []).filter((c) => c >= 1 && c <= courtCount)
  // Exclusivas acima de `courtCount` são ignoradas; sem nenhuma dentro da faixa, a categoria usa as quadras comuns.
  const own = inRange(courtsByCategory.get(categoryId))
  if (own.length) return [...own].sort((a, b) => a - b)
  const reserved = new Set([...courtsByCategory.values()].flatMap(inRange))
  const result: number[] = []
  for (let c = 1; c <= courtCount; c++) if (!reserved.has(c)) result.push(c)
  return result
}

export function courtBoard(courtCount: number, matches: readonly CourtMatch[], courtsByCategory: CourtsByCategory): CourtState[] {
  const board: CourtState[] = []
  for (let c = 1; c <= courtCount; c++) {
    board.push({
      courtNumber: c,
      status: 'free',
      matchId: null,
      freeSince: null,
      reservedFor: [...courtsByCategory].filter(([, courts]) => courts?.includes(c)).map(([id]) => id).sort(),
    })
  }
  const at = (n: number | null) => (n !== null && n >= 1 && n <= courtCount ? board[n - 1] : undefined)
  for (const m of matches) {
    const court = at(m.courtNumber)
    if (!court) continue
    if (holdsCourt(m)) {
      // Em andamento vence chamada, se as duas aparecerem na mesma quadra.
      if (court.status !== 'playing') {
        court.status = m.status === 'in_progress' ? 'playing' : 'called'
        court.matchId = m.id
      }
    } else if (isFinished(m.status) && m.finishedAt && (!court.freeSince || m.finishedAt > court.freeSince)) {
      court.freeSince = m.finishedAt
    }
  }
  for (const court of board) if (court.status !== 'free') court.freeSince = null
  return board
}

/** Quadra livre há mais tempo entre as permitidas; `null` se nenhuma está livre. */
export function suggestCourt(board: readonly CourtState[], allowed: readonly number[]): number | null {
  const allowedSet = new Set(allowed)
  const free = board.filter((c) => c.status === 'free' && allowedSet.has(c.courtNumber))
  free.sort((a, b) =>
    (a.freeSince?.getTime() ?? Number.NEGATIVE_INFINITY) - (b.freeSince?.getTime() ?? Number.NEGATIVE_INFINITY) ||
    a.courtNumber - b.courtNumber)
  return free[0]?.courtNumber ?? null
}

export type CallCheck =
  | { ok: true; courtNumber: number }
  | { ok: false; status: 409 | 422; code: string; error: string }

/**
 * Valida "Chamar partida" e escolhe a quadra: a pedida ou a sugerida. A partida precisa estar pendente,
 * sem quadra, com os dois lados e sem atleta em outra partida chamada ou em andamento.
 */
export function checkCall(input: {
  match: CourtMatch
  courtCount: number
  matches: readonly CourtMatch[]
  courtsByCategory: CourtsByCategory
  athletesByRegistrationId: ReadonlyMap<string, readonly string[]>
  requestedCourt?: number
}): CallCheck {
  const { match, courtCount, matches, courtsByCategory, athletesByRegistrationId, requestedCourt } = input
  if (match.status !== 'pending') return { ok: false, status: 409, code: 'MATCH_NOT_CALLABLE', error: 'Só uma partida pendente pode ser chamada.' }
  if (!match.registration1Id || !match.registration2Id) {
    return { ok: false, status: 422, code: 'MATCH_NOT_READY', error: 'A partida ainda não tem os dois participantes definidos.' }
  }
  if (match.courtNumber !== null) return { ok: false, status: 409, code: 'MATCH_ALREADY_CALLED', error: `A partida já foi chamada para a quadra ${match.courtNumber}.` }

  const athletesOf = (m: CourtMatch) =>
    [m.registration1Id, m.registration2Id].flatMap((id) => (id ? [...(athletesByRegistrationId.get(id) ?? [])] : []))
  const mine = new Set(athletesOf(match))
  const busy = matches.some((m) => m.id !== match.id && (m.status === 'in_progress' || holdsCourt(m)) && athletesOf(m).some((a) => mine.has(a)))
  if (busy) return { ok: false, status: 409, code: 'ATHLETE_BUSY', error: 'Um atleta desta partida está em outra partida chamada ou em andamento.' }

  const board = courtBoard(courtCount, matches, courtsByCategory)
  const allowed = allowedCourts(courtCount, match.categoryId, courtsByCategory)
  if (requestedCourt !== undefined) {
    if (!allowed.includes(requestedCourt)) {
      return { ok: false, status: 422, code: 'COURT_NOT_ALLOWED', error: `A quadra ${requestedCourt} não está disponível para esta categoria.` }
    }
    if (board[requestedCourt - 1]?.status !== 'free') {
      return { ok: false, status: 409, code: 'COURT_BUSY', error: `A quadra ${requestedCourt} está ocupada.` }
    }
    return { ok: true, courtNumber: requestedCourt }
  }
  const suggested = suggestCourt(board, allowed)
  if (suggested === null) return { ok: false, status: 409, code: 'NO_FREE_COURT', error: 'Nenhuma quadra livre para esta categoria.' }
  return { ok: true, courtNumber: suggested }
}
