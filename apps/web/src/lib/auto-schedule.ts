// Apoio da agenda automática: validação do formulário, corpo da requisição e agrupamento da
// proposta por dia e quadra. Funções puras, testadas em auto-schedule.test.ts.

export interface AutoScheduleForm {
  courts: string
  /** Valor de `datetime-local`: "YYYY-MM-DDTHH:mm", no fuso do navegador. */
  startAt: string
  matchMinutes: string
  restMinutes: string
  /** "HH:mm" ou vazio (sem janela): as partidas do dia ficam entre início e fim. */
  dayStartsAt: string
  dayEndsAt: string
  reschedule: boolean
  /** Duração estimada pela pontuação de cada fase (ver `estimateMatchMinutes`). */
  estimate: boolean
  /** Minutos por fase (vazio = estimativa ou duração padrão). */
  groupsMinutes: string
  knockoutMinutes: string
  semifinalMinutes: string
  finalMinutes: string
  /** Pausa diária (ex.: almoço), "HH:mm"; vazio = sem pausa. */
  breakStart: string
  breakEnd: string
  phase: 'all' | 'groups' | 'knockout'
  /** Categorias a agendar; vazio = todas. */
  categoryIds: string[]
  /** Modo avançado: só com ele ligado `roundStarts` vai para a API. */
  advanced: boolean
  /** Início de cada rodada por categoria ("HH:mm", vazio = sem exigência); posição 0 = rodada 1 (a primeira jogada). */
  roundStarts: Record<string, string[]>
  /** Só lista as partidas das categorias sem horário, sem horário nem quadra, para montar à mão. Nunca grava. */
  listOnly: boolean
  /** Só estas rodadas da eliminatória, a partir da final (1 = final, 2 = semifinais...); vazio = todas. */
  rounds: number[]
  /** Só o dia de `startAt`: o que não cabe nele fica sem horário. */
  singleDay: boolean
}

export type AutoScheduleField = 'courts' | 'startAt' | 'matchMinutes' | 'restMinutes' | 'dayStartsAt' | 'dayEndsAt' | 'groupsMinutes' | 'knockoutMinutes' | 'semifinalMinutes' | 'finalMinutes' | 'breakStart' | 'breakEnd'
export type AutoScheduleFormErrors = Partial<Record<AutoScheduleField, string>>

export interface AutoScheduleRequest {
  courts: number
  startAt: string
  matchMinutes?: number
  restMinutes: number
  dayStartsAt?: string
  dayEndsAt?: string
  reschedule: boolean
  estimateByScoring: boolean
  phaseMinutes?: { groups?: number; knockout?: number; semifinal?: number; final?: number }
  breaks: { start: string; end: string }[]
  phase: 'all' | 'groups' | 'knockout'
  categoryIds?: string[]
  roundStarts?: Record<string, (string | null)[]>
  dryRun: boolean
  listOnly?: boolean
  rounds?: number[]
  singleDay?: boolean
}

export interface AutoScheduleItem {
  matchId: string
  categoryId: string
  categoryName: string
  discipline: string
  round: number
  roundLabel: string
  position: number
  participant1: string | null
  participant2: string | null
}

export interface AutoScheduleAssignment extends AutoScheduleItem {
  courtNumber: number
  /** ISO em UTC. */
  scheduledAt: string
}

export interface AutoScheduleUnscheduled extends AutoScheduleItem {
  reason: string
}

export interface AutoScheduleResponse {
  dryRun: boolean
  applied: boolean
  summary: { planned: number; unscheduled: number }
  assignments: AutoScheduleAssignment[]
  unscheduled: AutoScheduleUnscheduled[]
  warnings: string[]
  /** Só com `listOnly`: partidas de categorias sem horário, na ordem de jogo. */
  untimed?: AutoScheduleItem[]
}

const INTEGER = /^\d+$/

function checkInteger(value: string, min: number, max: number, label: string): string | undefined {
  const text = value.trim()
  if (!text) return `Informe ${label}.`
  if (!INTEGER.test(text)) return 'Use um número inteiro.'
  const n = Number(text)
  if (n < min || n > max) return `Use um valor de ${min} a ${max}.`
  return undefined
}

export function validateAutoScheduleForm(form: AutoScheduleForm): AutoScheduleFormErrors {
  const errors: AutoScheduleFormErrors = {}
  const courts = checkInteger(form.courts, 1, 32, 'o número de quadras')
  if (courts) errors.courts = courts
  const match = form.matchMinutes.trim() ? checkInteger(form.matchMinutes, 5, 240, 'a duração da partida') : undefined
  if (match) errors.matchMinutes = match
  const rest = checkInteger(form.restMinutes, 0, 240, 'o descanso')
  if (rest) errors.restMinutes = rest
  if (!form.startAt) errors.startAt = 'Informe a data e a hora de início.'
  else if (Number.isNaN(new Date(form.startAt).getTime())) errors.startAt = 'Data e hora inválidas.'
  const timeOfDay = /^([01]\d|2[0-3]):[0-5]\d$/
  const starts = form.dayStartsAt.trim()
  const ends = form.dayEndsAt.trim()
  if (starts && !timeOfDay.test(starts)) errors.dayStartsAt = 'Use o formato HH:mm.'
  if (ends && !timeOfDay.test(ends)) errors.dayEndsAt = 'Use o formato HH:mm.'
  if (starts && ends && !errors.dayStartsAt && !errors.dayEndsAt && ends <= starts) {
    errors.dayEndsAt = 'O fim do dia deve ser depois do início.'
  }
  for (const [field, label] of [['groupsMinutes', 'a duração dos grupos'], ['knockoutMinutes', 'a duração da eliminatória'], ['semifinalMinutes', 'a duração da semifinal'], ['finalMinutes', 'a duração da final']] as const) {
    if (form[field].trim()) {
      const error = checkInteger(form[field], 5, 240, label)
      if (error) errors[field] = error
    }
  }
  const pauseStart = form.breakStart.trim()
  const pauseEnd = form.breakEnd.trim()
  if (pauseStart || pauseEnd) {
    if (!timeOfDay.test(pauseStart)) errors.breakStart = 'Informe o início da pausa (HH:mm).'
    if (!timeOfDay.test(pauseEnd)) errors.breakEnd = 'Informe o fim da pausa (HH:mm).'
    if (!errors.breakStart && !errors.breakEnd && pauseEnd <= pauseStart) errors.breakEnd = 'O fim da pausa deve ser depois do início.'
  }
  return errors
}

/** "YYYY-MM-DDTHH:mm" local → ISO 8601 com o deslocamento local (ex.: "2026-10-24T09:00:00-03:00"). */
export function toOffsetIso(local: string, offsetMinutes?: number): string {
  const offset = offsetMinutes ?? -new Date(local).getTimezoneOffset()
  const sign = offset < 0 ? '-' : '+'
  const abs = Math.abs(offset)
  const hh = String(Math.floor(abs / 60)).padStart(2, '0')
  const mm = String(abs % 60).padStart(2, '0')
  const withSeconds = /T\d{2}:\d{2}$/.test(local) ? `${local}:00` : local
  return `${withSeconds}${sign}${hh}:${mm}`
}

/** Início por rodada só no modo avançado, só das categorias escolhidas (ou todas) e só com algum horário preenchido. */
function roundStartsOf(form: AutoScheduleForm): { roundStarts?: Record<string, (string | null)[]> } {
  if (!form.advanced) return {}
  const entries = Object.entries(form.roundStarts)
    .filter(([id]) => form.categoryIds.length === 0 || form.categoryIds.includes(id))
    .map(([id, times]) => [id, times.map((t) => t.trim() || null)] as const)
    .filter(([, times]) => times.some((t) => t !== null))
  return entries.length ? { roundStarts: Object.fromEntries(entries) } : {}
}

/** Só chame com um formulário sem erros de `validateAutoScheduleForm`. */
export function buildAutoScheduleRequest(form: AutoScheduleForm, dryRun: boolean): AutoScheduleRequest {
  return {
    courts: Number(form.courts),
    startAt: toOffsetIso(form.startAt),
    ...(form.matchMinutes.trim() ? { matchMinutes: Number(form.matchMinutes) } : {}),
    restMinutes: Number(form.restMinutes),
    ...(form.dayStartsAt.trim() ? { dayStartsAt: form.dayStartsAt.trim() } : {}),
    ...(form.dayEndsAt.trim() ? { dayEndsAt: form.dayEndsAt.trim() } : {}),
    reschedule: form.reschedule,
    estimateByScoring: form.estimate,
    ...phaseMinutesOf(form),
    breaks: form.breakStart.trim() ? [{ start: form.breakStart.trim(), end: form.breakEnd.trim() }] : [],
    phase: form.phase,
    ...(form.categoryIds.length ? { categoryIds: form.categoryIds } : {}),
    ...roundStartsOf(form),
    dryRun,
    ...(form.listOnly ? { listOnly: true } : {}),
    ...(form.rounds.length ? { rounds: [...form.rounds].sort((a, b) => a - b) } : {}),
    ...(form.singleDay ? { singleDay: true } : {}),
  }
}

export interface ScheduleDayRow {
  /** "HH:mm" no fuso de exibição. */
  time: string
  /** Quadra → partida. */
  cells: Map<number, AutoScheduleAssignment>
}

export interface ScheduleDay {
  key: string
  label: string
  /** Quadras com partida nesse dia, em ordem. */
  courts: number[]
  rows: ScheduleDayRow[]
}

/** Agrupa a proposta por dia e, dentro dele, por horário (linhas) e quadra (colunas). */
export function groupAssignmentsByDay(assignments: AutoScheduleAssignment[], timeZone?: string): ScheduleDay[] {
  const keyOf = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' })
  const labelOf = new Intl.DateTimeFormat('pt-BR', { timeZone, weekday: 'long', day: '2-digit', month: 'long' })
  const timeOf = new Intl.DateTimeFormat('pt-BR', { timeZone, hour: '2-digit', minute: '2-digit', hour12: false })

  const sorted = [...assignments].sort(
    (a, b) => Date.parse(a.scheduledAt) - Date.parse(b.scheduledAt) || a.courtNumber - b.courtNumber,
  )
  const days = new Map<string, ScheduleDay>()
  for (const a of sorted) {
    const date = new Date(a.scheduledAt)
    const key = keyOf.format(date)
    let day = days.get(key)
    if (!day) {
      day = { key, label: labelOf.format(date), courts: [], rows: [] }
      days.set(key, day)
    }
    if (!day.courts.includes(a.courtNumber)) day.courts.push(a.courtNumber)
    const time = timeOf.format(date)
    let row = day.rows.find((r) => r.time === time)
    if (!row) {
      row = { time, cells: new Map() }
      day.rows.push(row)
    }
    row.cells.set(a.courtNumber, a)
  }
  for (const day of days.values()) day.courts.sort((x, y) => x - y)
  return [...days.values()]
}

const PHASE_FIELDS = [['groupsMinutes', 'groups'], ['knockoutMinutes', 'knockout'], ['semifinalMinutes', 'semifinal'], ['finalMinutes', 'final']] as const

function phaseMinutesOf(form: AutoScheduleForm): Pick<AutoScheduleRequest, 'phaseMinutes'> {
  const entries = PHASE_FIELDS.filter(([field]) => form[field].trim()).map(([field, key]) => [key, Number(form[field])] as const)
  return entries.length ? { phaseMinutes: Object.fromEntries(entries) } : {}
}
