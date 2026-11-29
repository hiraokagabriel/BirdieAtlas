// Distribuição dinâmica de quadras: as partidas não nascem com quadra. Cada quadra livre do torneio
// recebe a próxima partida pronta da fila; quando uma partida termina, a quadra dela fica livre de novo.
// Função pura: recebe o estado e devolve as atribuições, sem tocar no banco.
//
// - Quadra ocupada: tem partida em andamento, ou pendente com os dois lados, com aquele `courtNumber`
//   (pendente que perdeu um lado na cascata não segura a quadra; `fillFreeCourts` limpa a quadra dela).
// - Partida pronta: pendente, sem quadra, com os dois lados definidos e nenhum atleta já numa quadra.
// - Ordem da fila: horário estimado (sem horário por último), fase (primeira fase antes), chave, posição.
//
// shortcut: não respeita o descanso mínimo entre partidas do mesmo atleta; o horário estimado da agenda
// automática já o considera. Se a mesa pedir descanso garantido, guardar o fim de cada partida e filtrar aqui.

export type AllocationMatchStatus = 'pending' | 'in_progress' | 'completed' | 'walkover' | 'retired'

export interface AllocationMatch {
  id: string
  drawId: string
  round: number
  position: number
  status: AllocationMatchStatus
  registration1Id: string | null
  registration2Id: string | null
  scheduledAt: Date | null
  courtNumber: number | null
}

export interface AllocateCourtsInput {
  courts: number
  matches: readonly AllocationMatch[]
  /** Atletas de cada inscrição (os dois parceiros numa dupla). */
  athletesByRegistrationId: ReadonlyMap<string, readonly string[]>
}

export interface CourtAssignment {
  matchId: string
  courtNumber: number
}

const holdsCourt = (m: AllocationMatch): m is AllocationMatch & { courtNumber: number } =>
  m.courtNumber !== null && (m.status === 'in_progress' || (m.status === 'pending' && !!m.registration1Id && !!m.registration2Id))

export function allocateCourts({ courts, matches, athletesByRegistrationId }: AllocateCourtsInput): CourtAssignment[] {
  if (!Number.isInteger(courts) || courts < 1) return []

  const athletesOf = (m: AllocationMatch): string[] =>
    [m.registration1Id, m.registration2Id].flatMap((id) => (id ? [...(athletesByRegistrationId.get(id) ?? [])] : []))

  const busyCourts = new Set<number>()
  const busyAthletes = new Set<string>()
  for (const m of matches) {
    // Em andamento sem quadra também ocupa os atletas.
    if (m.status === 'in_progress') for (const a of athletesOf(m)) busyAthletes.add(a)
    if (!holdsCourt(m)) continue
    busyCourts.add(m.courtNumber)
    for (const a of athletesOf(m)) busyAthletes.add(a)
  }

  const freeCourts: number[] = []
  for (let court = 1; court <= courts; court++) if (!busyCourts.has(court)) freeCourts.push(court)
  if (!freeCourts.length) return []

  const maxRoundByDraw = new Map<string, number>()
  for (const m of matches) maxRoundByDraw.set(m.drawId, Math.max(maxRoundByDraw.get(m.drawId) ?? 0, m.round))
  const phase = (m: AllocationMatch) => (maxRoundByDraw.get(m.drawId) ?? m.round) - m.round
  const time = (m: AllocationMatch) => m.scheduledAt?.getTime() ?? Number.POSITIVE_INFINITY

  const queue = matches
    .filter((m) => m.status === 'pending' && m.courtNumber === null && m.registration1Id && m.registration2Id)
    .sort((a, b) =>
      time(a) - time(b) ||
      phase(a) - phase(b) ||
      (a.drawId < b.drawId ? -1 : a.drawId > b.drawId ? 1 : 0) ||
      a.position - b.position ||
      (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))

  const assignments: CourtAssignment[] = []
  for (const m of queue) {
    const court = freeCourts[assignments.length]
    if (court === undefined) break
    const athletes = athletesOf(m)
    if (athletes.some((a) => busyAthletes.has(a))) continue
    for (const a of athletes) busyAthletes.add(a)
    assignments.push({ matchId: m.id, courtNumber: court })
  }
  return assignments
}
