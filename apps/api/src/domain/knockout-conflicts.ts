// Avisos de conflito de horário ao editar a primeira fase da eliminatória. Só avisa, nunca bloqueia.
// Compara horários exatamente iguais; sobreposição por duração fica com a agenda automática.

export interface TimedMatch {
  id: string
  scheduledAt: number
  courtNumber: number | null
  /** Eliminatória: os grupos de onde vêm as vagas (os atletas só são conhecidos quando o grupo termina). */
  sourceGroups?: readonly string[]
  /** Fase de grupos: o grupo da partida. */
  groupKey?: string | null
}

export interface EditedMatch extends TimedMatch {
  position: number
}

export type ScheduleConflict =
  | { kind: 'courts'; at: string; positions: number[]; count: number; limit: number }
  | { kind: 'court'; at: string; positions: number[]; court: number }
  | { kind: 'group'; at: string; positions: number[]; groupKey: string }

/** `edited`: partidas da primeira fase com horário. `others`: as demais partidas agendadas do torneio. */
export function scheduleConflicts(edited: readonly EditedMatch[], others: readonly TimedMatch[], courtCount: number | null): ScheduleConflict[] {
  const out: ScheduleConflict[] = []
  const times = [...new Set(edited.map((m) => m.scheduledAt))].sort((a, b) => a - b)
  for (const time of times) {
    const mine = edited.filter((m) => m.scheduledAt === time)
    const at = new Date(time).toISOString()
    const positions = mine.map((m) => m.position)
    const sameTime = [...mine, ...others.filter((m) => m.scheduledAt === time)]
    if (courtCount && sameTime.length > courtCount) out.push({ kind: 'courts', at, positions, count: sameTime.length, limit: courtCount })
    for (const court of new Set(mine.map((m) => m.courtNumber).filter((c): c is number => c !== null))) {
      if (sameTime.filter((m) => m.courtNumber === court).length > 1) {
        out.push({ kind: 'court', at, positions: mine.filter((m) => m.courtNumber === court).map((m) => m.position), court })
      }
    }
    for (const groupKey of new Set(others.filter((m) => m.scheduledAt === time && m.groupKey).map((m) => m.groupKey as string))) {
      const hit = mine.filter((m) => m.sourceGroups?.includes(groupKey))
      if (hit.length) out.push({ kind: 'group', at, positions: hit.map((m) => m.position), groupKey })
    }
  }
  return out
}
