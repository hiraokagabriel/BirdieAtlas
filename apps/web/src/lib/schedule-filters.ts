/** Filtros da aba Agenda: puros, sem React, para testar e para ir na URL. */

export type ScheduleStatus = 'all' | 'pending' | 'in_progress' | 'completed'

export type ScheduleFilters = {
  /** Busca por nome de atleta ou parceiro. */
  q: string
  categories: string[]
  disciplines: string[]
  status: ScheduleStatus
  /** "YYYY-MM-DD" (dia local) ou "". */
  day: string
  /** "HH:mm" (hora local) ou "". */
  from: string
  to: string
  /** Número da quadra ou "". */
  court: string
  noTime: boolean
  next2h: boolean
  conflicts: boolean
}

export type ScheduleMatch = {
  id: string
  status: string
  scheduledAt: string | null
  courtNumber: number | null
  categoryId: string
  discipline: string
  athletes: { id: string; name: string }[]
}

export const EMPTY_FILTERS: ScheduleFilters = {
  q: '', categories: [], disciplines: [], status: 'all', day: '', from: '', to: '',
  court: '', noTime: false, next2h: false, conflicts: false,
}

const FINISHED = new Set(['completed', 'walkover', 'retired'])
// shortcut: janela fixa de 30 min, pois a duração da partida não é guardada; trocar pela duração real quando existir.
const CONFLICT_WINDOW_MS = 30 * 60_000
const NEXT_WINDOW_MS = 2 * 60 * 60_000

export function normalizeText(s: string): string {
  return s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().trim()
}

const pad = (n: number) => String(n).padStart(2, '0')
export function localDay(iso: string): string {
  const d = new Date(iso)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}
export function localTime(iso: string): string {
  const d = new Date(iso)
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/** Ids das partidas em que um atleta tem outra partida não encerrada a menos de 30 min. */
export function findConflicts(matches: ScheduleMatch[]): Set<string> {
  const byAthlete = new Map<string, { id: string; t: number }[]>()
  for (const m of matches) {
    if (!m.scheduledAt || FINISHED.has(m.status)) continue
    const t = new Date(m.scheduledAt).getTime()
    for (const a of m.athletes) byAthlete.set(a.id, [...(byAthlete.get(a.id) ?? []), { id: m.id, t }])
  }
  const out = new Set<string>()
  for (const list of byAthlete.values()) {
    list.sort((a, b) => a.t - b.t)
    // Ordenado, basta comparar vizinhos: se a e c conflitam, b entre eles conflita com ambos.
    for (let i = 1; i < list.length; i++) {
      if (list[i].t - list[i - 1].t < CONFLICT_WINDOW_MS) { out.add(list[i].id); out.add(list[i - 1].id) }
    }
  }
  return out
}

export function countActive(f: ScheduleFilters): number {
  return (f.q ? 1 : 0) + (f.categories.length ? 1 : 0) + (f.disciplines.length ? 1 : 0) + (f.status !== 'all' ? 1 : 0)
    + (f.day ? 1 : 0) + (f.from || f.to ? 1 : 0) + (f.court ? 1 : 0)
    + (f.noTime ? 1 : 0) + (f.next2h ? 1 : 0) + (f.conflicts ? 1 : 0)
}

export function filterSchedule<T extends ScheduleMatch>(matches: T[], f: ScheduleFilters, now: Date = new Date()): T[] {
  const q = normalizeText(f.q)
  const conflicts = f.conflicts ? findConflicts(matches) : null
  const nowMs = now.getTime()
  return matches.filter((m) => {
    if (q && !m.athletes.some((a) => normalizeText(a.name).includes(q))) return false
    if (f.categories.length && !f.categories.includes(m.categoryId)) return false
    if (f.disciplines.length && !f.disciplines.includes(m.discipline)) return false
    if (f.status === 'completed' ? !FINISHED.has(m.status) : f.status !== 'all' && m.status !== f.status) return false
    if (f.court && String(m.courtNumber ?? '') !== f.court) return false
    if (f.noTime && m.scheduledAt) return false
    if (conflicts && !conflicts.has(m.id)) return false
    const needsTime = f.day || f.from || f.to || f.next2h
    if (needsTime) {
      if (!m.scheduledAt) return false
      if (f.day && localDay(m.scheduledAt) !== f.day) return false
      const hm = localTime(m.scheduledAt)
      if (f.from && hm < f.from) return false
      if (f.to && hm > f.to) return false
      // Encerradas fora; pendentes ou ao vivo atrasadas (horário já passou) entram.
      if (f.next2h && (FINISHED.has(m.status) || new Date(m.scheduledAt).getTime() > nowMs + NEXT_WINDOW_MS)) return false
    }
    return true
  })
}

const KEYS = ['q', 'cat', 'disc', 'st', 'dia', 'de', 'ate', 'quadra', 'sem', 'prox', 'conf'] as const
const csv = (s: string | null) => (s ? s.split(',').filter(Boolean) : [])

export function filtersFromParams(p: URLSearchParams, opts: { readonly?: boolean } = {}): ScheduleFilters {
  const st = p.get('st')
  return {
    q: p.get('q') ?? '',
    categories: csv(p.get('cat')),
    disciplines: csv(p.get('disc')),
    status: st === 'pending' || st === 'in_progress' || st === 'completed' ? st : 'all',
    day: p.get('dia') ?? '',
    from: p.get('de') ?? '',
    to: p.get('ate') ?? '',
    court: p.get('quadra') ?? '',
    noTime: p.get('sem') === '1',
    next2h: p.get('prox') === '1',
    // Público não calcula conflitos: ignora `conf` da URL.
    conflicts: !opts.readonly && p.get('conf') === '1',
  }
}

/** Descarta da URL valores que não existem nos dados carregados (dia, quadra, categoria). */
export function sanitizeFilters(
  f: ScheduleFilters,
  valid: { days: string[]; courts: number[]; categoryIds: string[] },
): ScheduleFilters {
  return {
    ...f,
    day: valid.days.includes(f.day) ? f.day : '',
    court: valid.courts.map(String).includes(f.court) ? f.court : '',
    categories: f.categories.filter((c) => valid.categoryIds.includes(c)),
  }
}

/** Reescreve só as chaves dos filtros e preserva o resto da query (ex.: a aba). */
export function filtersToParams(f: ScheduleFilters, base: URLSearchParams): URLSearchParams {
  const p = new URLSearchParams(base)
  for (const k of KEYS) p.delete(k)
  const set = (k: string, v: string) => { if (v) p.set(k, v) }
  set('q', f.q); set('cat', f.categories.join(',')); set('disc', f.disciplines.join(','))
  if (f.status !== 'all') p.set('st', f.status)
  set('dia', f.day); set('de', f.from); set('ate', f.to); set('quadra', f.court)
  if (f.noTime) p.set('sem', '1')
  if (f.next2h) p.set('prox', '1')
  if (f.conflicts) p.set('conf', '1')
  return p
}
