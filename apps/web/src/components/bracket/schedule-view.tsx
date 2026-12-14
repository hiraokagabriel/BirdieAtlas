'use client'

import Link from 'next/link'
import { Suspense, useId, useMemo, useState, type ReactNode } from 'react'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useSearchParams } from 'next/navigation'
import { useQuery } from '@tanstack/react-query'
import { apiFetch } from '@/lib/api'
import { ScheduleDialog } from './schedule-dialog'
import { AutoScheduleDialog } from './auto-schedule-dialog'
import { ClearScheduleDialog } from './clear-schedule-dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Field, FIELD_CONTROL_CLASS } from '@/components/ui/field'
import { ChoiceGroup } from '@/components/ui/choice-group'
import { Skeleton } from '@/components/ui/skeleton'
import { ErrorNotice } from '@/components/public/notices'
import { AlertTriangle, Pencil, Search, SlidersHorizontal, Trash2, Wand2 } from 'lucide-react'
import {
  countActive, EMPTY_FILTERS, filterSchedule, filtersFromParams, filtersToParams, findConflicts, localDay, sanitizeFilters,
  type ScheduleFilters, type ScheduleStatus,
} from '@/lib/schedule-filters'
import { CalendarClock } from '@/components/icons/ba'
import { DISCIPLINE_PILL, DISCIPLINE_PILL_ACTIVE, disciplineShort } from '@/lib/discipline'
import { DISCIPLINE_LABELS, disciplineLabel } from '@/lib/labels'
import { cn } from '@/lib/utils'
import { isFinishedStatus, matchWinner, setsOf, type SetScore } from '@/lib/bracket'

const statusLabel: Record<string, { label: string; dot: string }> = {
  pending: { label: 'Aguardando', dot: 'bg-muted-foreground/40' },
  // Amarelo-peteca só no estado vivo (docs/DESIGN.md, Regra do Agora).
  in_progress: { label: 'Ao vivo', dot: 'bg-live motion-safe:animate-pulse' },
  completed: { label: 'Encerrada', dot: 'bg-info' },
  walkover: { label: 'W.O.', dot: 'bg-muted-foreground' },
  retired: { label: 'Ret.', dot: 'bg-destructive' },
  cancelled: { label: 'Cancelada', dot: 'bg-destructive' },
}

type Category = { id: string; name: string; discipline: string }
type Match = {
  id: string; drawId: string; round: number; roundLabel?: string | null; position: number; status: string
  registration1Id: string | null; registration2Id: string | null
  scheduledAt: string | null; courtNumber: number | null; plannedCourt?: number | null; nextMatchId: string | null
}
type Registration = {
  id: string; athleteId: string | null; athlete2Id: string | null; seed: number | null
  athleteName: string | null; athlete2Name: string | null
  qualifierLabel?: string | null
}

type Props = {
  tournamentId: string
  categories: Category[]
  readonly?: boolean
  /** "YYYY-MM-DD": dia sugerido para o início da agenda automática. */
  defaultStartDate?: string
  /** Público: link de cada nome (as partidas do jogador no torneio). Sem ele, os nomes são texto. */
  playerHref?: (athleteId: string) => string
  /** Uma aba por dia de jogo (só aparece com mais de um dia). Cada aba mostra só os jogos daquele dia. */
  dayTabs?: boolean
}

const NO_TIME_TAB = 'sem-horario'

function getAthleteLabel(regId: string | null, regs: Registration[]): string {
  if (!regId) return 'A definir'
  const reg = regs.find((r) => r.id === regId)
  if (!reg) return '?'
  if (reg.athleteId === null) return reg.qualifierLabel ?? 'A definir'
  return reg.athlete2Id ? `${reg.athleteName ?? '?'} / ${reg.athlete2Name ?? '?'}` : (reg.athleteName ?? '?')
}

/** Lado da partida: nomes (com link quando `href` vem) ou "A definir". */
function SideNames({ regId, regs, href, strong = false }: { regId: string | null; regs: Registration[]; href: ((id: string) => string) | undefined; strong?: boolean }) {
  // `strong`: vencedor da partida encerrada (700 em vez de 500).
  const weight = strong ? 'font-bold' : 'font-medium'
  const reg = regId ? regs.find((r) => r.id === regId) : undefined
  if (reg && reg.athleteId === null && reg.qualifierLabel) {
    return <span className={weight}>{reg.qualifierLabel} <span className="font-normal text-muted-foreground">— a definir</span></span>
  }
  if (!reg || !href || reg.athleteId === null) return <span className={weight}>{getAthleteLabel(regId, regs)}</span>
  const people = [{ id: reg.athleteId, name: reg.athleteName ?? '?' }, ...(reg.athlete2Id ? [{ id: reg.athlete2Id, name: reg.athlete2Name ?? '?' }] : [])]
  return (
    <span className={weight}>
      {people.map((p, i) => (
        <span key={p.id}>
          {i > 0 && ' / '}
          <Link href={href(p.id)} className="inline-flex min-h-6 items-center rounded-sm underline decoration-muted-foreground/50 underline-offset-4 hover:decoration-primary focus-visible:outline-offset-2">{p.name}</Link>
        </span>
      ))}
    </span>
  )
}

function getRoundLabel(round: number): string {
  return round === 1 ? 'Final' : round === 2 ? 'Semifinal' : round === 3 ? 'Quartas' : `Fase ${round}`
}

const DISCIPLINES = Object.keys(DISCIPLINE_LABELS)
const STATUS_OPTIONS: { value: ScheduleStatus; label: string }[] = [
  { value: 'all', label: 'Todas' },
  ...(['pending', 'in_progress', 'completed'] as const).map((value) => ({ value, label: statusLabel[value]!.label })),
]
const CHIP = 'inline-flex min-h-(--control-h) items-center gap-1.5 rounded-md border px-3 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring'
const CHIP_IDLE = 'border-border bg-background text-foreground hover:bg-muted'
const CHIP_ON = 'border-primary bg-primary text-primary-foreground'

const toggle = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v])

// useSearchParams exige Suspense (senão o build estático das páginas que embutem a agenda falha); o fallback só aparece até a hidratação.
export function ScheduleView(props: Props) {
  return (
    <Suspense fallback={<Skeleton className="h-40 w-full" />}>
      <ScheduleViewInner {...props} />
    </Suspense>
  )
}

function ScheduleViewInner({ tournamentId, categories, readonly = false, defaultStartDate, playerHref, dayTabs = false }: Props) {
  const [dayTab, setDayTab] = useState('')
  const searchParams = useSearchParams()
  const panelId = useId()
  const [filters, setFiltersState] = useState<ScheduleFilters>(() => filtersFromParams(searchParams, { readonly }))
  const [panelOpen, setPanelOpen] = useState(false)
  // Atualiza o estado na hora e a URL sem recarregar; as demais chaves da query ficam como estão.
  const setFilters = (patch: Partial<ScheduleFilters>) => {
    const next = { ...filters, ...patch }
    setFiltersState(next)
    const params = filtersToParams(next, new URLSearchParams(window.location.search))
    // Com filtro ativo, o link tem de reabrir na Agenda (público e admin usam aba=agenda).
    if (countActive(next) > 0) params.set('aba', 'agenda')
    const qs = params.toString()
    window.history.replaceState(null, '', qs ? `${window.location.pathname}?${qs}` : window.location.pathname)
  }
  const clearFilters = () => setFilters(EMPTY_FILTERS)
  const [selectedMatch, setSelectedMatch] = useState<(Match & { drawId: string; categoryId: string }) | null>(null)
  const [selectedP1, setSelectedP1] = useState('')
  const [selectedP2, setSelectedP2] = useState('')
  const [autoOpen, setAutoOpen] = useState(false)
  const [selected, setSelected] = useState<Set<string>>(() => new Set())
  const [clearOpen, setClearOpen] = useState(false)

  const { data: allData, isPending, isError, error, refetch } = useQuery({
    // As categorias chegam depois do torneio: sem elas na chave, abrir a aba cedo demais deixava a lista vazia para sempre.
    queryKey: ['schedule-all', tournamentId, categories.map((c) => c.id)],
    queryFn: async () => {
      type Loaded = { category: Category; matches: Match[]; registrations: Registration[] }
      if (readonly) {
        // Público: as chaves publicadas do torneio todo numa chamada só (em cache na API). Antes eram 3 chamadas por categoria,
        // uma categoria de cada vez: um torneio de 31 categorias levava mais de 20 s e gastava um terço do limite de leituras por minuto.
        const brackets = await apiFetch<{ category: { id: string }; draw: { id: string }; matches: Match[]; registrations: Registration[] }[]>(`/tournaments/${tournamentId}/brackets`)
        const byCategory = new Map(brackets.map((b) => [b.category.id, b]))
        return categories.flatMap((category): Loaded[] => {
          const b = byCategory.get(category.id)
          return b ? [{ category, matches: b.matches.map((m) => ({ ...m, drawId: b.draw.id })), registrations: b.registrations }] : []
        })
      }
      // Admin vê também chave não publicada, então busca por categoria, mas todas ao mesmo tempo.
      const loaded = await Promise.all(
        categories.map(async (cat): Promise<Loaded | null> => {
          const drawList = await apiFetch<{ id: string }[]>(`/tournaments/categories/${cat.id}/draws`)
          const draw = drawList[0]
          if (!draw) return null
          const [matchList, regList] = await Promise.all([
            apiFetch<Match[]>(`/draws/${draw.id}/matches`),
            apiFetch<Registration[]>(`/tournaments/categories/${cat.id}/registrations`),
          ])
          return { category: cat, matches: matchList.map((m) => ({ ...m, drawId: draw.id })), registrations: regList }
        }),
      )
      return loaded.filter((l): l is Loaded => l !== null)
    },
  })

  // Sets dos jogos encerrados: vêm das chaves publicadas (uma chamada para o torneio todo, em cache na API).
  const hasFinished = (allData ?? []).some(({ matches }) => matches.some((m) => isFinishedStatus(m.status)))
  const { data: setRows } = useQuery({
    queryKey: ['schedule-results', tournamentId],
    enabled: hasFinished,
    queryFn: () => apiFetch<{ results: SetScore[] }[]>(`/tournaments/${tournamentId}/brackets`),
    select: (brackets) => brackets.flatMap((b) => b.results),
    refetchInterval: readonly ? 30_000 : false,
  })

  // Flatten — inclui categoryId para satisfazer o tipo do selectedMatch; athletes alimenta busca e conflitos.
  const flatMatches = useMemo(() => (allData ?? []).flatMap(({ category, matches, registrations }) =>
    matches.map((m) => {
      const athletes = [m.registration1Id, m.registration2Id].flatMap((rid) => {
        const r = registrations.find((x) => x.id === rid)
        if (!r || !r.athleteId) return []
        return [{ id: r.athleteId, name: r.athleteName ?? '' }, ...(r.athlete2Id ? [{ id: r.athlete2Id, name: r.athlete2Name ?? '' }] : [])]
      })
      // Quadra chamada ou, na falta dela, a prevista pela agenda automática.
      return { ...m, courtNumber: m.courtNumber ?? m.plannedCourt ?? null, categoryId: category.id, discipline: category.discipline, athletes, category, registrations }
    })
  ), [allData])

  // Rodadas de cada categoria na ordem de jogo (número mais alto primeiro), para o modo avançado da agenda automática.
  const roundsByCategory = useMemo(() => Object.fromEntries((allData ?? []).map(({ category, matches }) => {
    const byRound = new Map<number, string>()
    for (const m of matches) if (!byRound.has(m.round)) byRound.set(m.round, (m.roundLabel ?? getRoundLabel(m.round)).replace(/^Grupo \S+ · /, ''))
    return [category.id, [...byRound.entries()].sort((a, b) => b[0] - a[0]).map(([, label]) => label)]
  })), [allData])

  const conflictIds = useMemo(() => (readonly ? new Set<string>() : findConflicts(flatMatches)), [flatMatches, readonly])
  const days = useMemo(() => [...new Set(flatMatches.flatMap((m) => (m.scheduledAt ? [localDay(m.scheduledAt)] : [])))].sort(), [flatMatches])
  const courts = useMemo(() => [...new Set(flatMatches.flatMap((m) => (m.courtNumber ? [m.courtNumber] : [])))].sort((a, b) => a - b), [flatMatches])

  // Valores da URL que não existem nos dados carregados são descartados (links velhos).
  const effective = useMemo(
    () => (allData ? sanitizeFilters(filters, { days, courts, categoryIds: categories.map((c) => c.id) }) : filters),
    [allData, filters, days, courts, categories],
  )
  const tournamentDisciplines = DISCIPLINES.filter((d) => categories.some((c) => c.discipline === d))
  const rangeError = effective.from && effective.to && effective.from > effective.to ? 'O horário inicial é maior que o final.' : undefined

  // Abas por dia: abre no dia de hoje se for dia de jogo, senão no primeiro. O dia da aba vale sobre o filtro "Dia".
  const dayTabsOn = dayTabs && days.length > 1
  const hasUnscheduled = flatMatches.some((m) => !m.scheduledAt)
  const today = localDay(new Date().toISOString())
  const selectedDay = !dayTabsOn ? '' : dayTab === NO_TIME_TAB && hasUnscheduled || days.includes(dayTab) ? dayTab : days.includes(today) ? today : days[0]!
  const tabFilters = selectedDay === NO_TIME_TAB ? { ...effective, noTime: true } : selectedDay ? { ...effective, day: selectedDay } : effective
  const wrapDay = (node: ReactNode) =>
    dayTabsOn ? <TabsContent value={selectedDay} className="mt-0 space-y-2">{node}</TabsContent> : node

  const filtered = filterSchedule(flatMatches, tabFilters)
    .sort((a, b) => {
      if (a.scheduledAt && b.scheduledAt) return new Date(a.scheduledAt).getTime() - new Date(b.scheduledAt).getTime()
      if (a.scheduledAt) return -1
      if (b.scheduledAt) return 1
      return 0
    })
  const active = countActive(effective)

  // Só partida pendente com horário perde o horário; ao vivo e encerrada ficam de fora da seleção.
  const removable = (m: { scheduledAt: string | null; status: string }) => !!m.scheduledAt && m.status === 'pending'
  const removableFiltered = filtered.filter(removable)
  const removableIds = useMemo(() => new Set(flatMatches.filter(removable).map((m) => m.id)), [flatMatches])
  // Seleção some sozinha quando a partida deixa de ser removível (horário removido, partida iniciada).
  const selectedIds = [...selected].filter((id) => removableIds.has(id))
  const toggleSelected = (id: string) =>
    setSelected((prev) => { const next = new Set(prev); if (next.has(id)) next.delete(id); else next.add(id); return next })

  const grouped: Record<string, typeof filtered> = {}
  for (const m of filtered) {
    const key = m.scheduledAt
      ? new Date(m.scheduledAt).toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long' })
      : 'Sem horário definido'
    grouped[key] = [...(grouped[key] ?? []), m]
  }

  return (
    <Tabs value={selectedDay} onValueChange={setDayTab} className="space-y-4">
      {dayTabsOn && (
        <TabsList aria-label="Dias do campeonato" className="gap-1 print:hidden">
          {days.map((d) => (
            <TabsTrigger key={d} value={d} className="font-semibold first-letter:uppercase">
              {new Date(`${d}T12:00:00`).toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit' })}
            </TabsTrigger>
          ))}
          {hasUnscheduled && <TabsTrigger value={NO_TIME_TAB} className="font-semibold">Sem horário</TabsTrigger>}
        </TabsList>
      )}
      {!(readonly && !isPending && !isError && flatMatches.length === 0) && (<div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-48 flex-1 sm:max-w-xs">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <Input
              type="search"
              aria-label="Buscar atleta"
              placeholder="Buscar atleta"
              value={filters.q}
              onChange={(e) => setFilters({ q: e.target.value })}
              className="pl-8"
            />
          </div>

          <fieldset className="min-w-0">
            <legend className="sr-only">Disciplina</legend>
            <div className="flex flex-wrap gap-1.5">
              {tournamentDisciplines.map((d) => {
                const on = effective.disciplines.includes(d)
                return (
                  <button
                    key={d}
                    type="button"
                    aria-pressed={on}
                    aria-label={disciplineLabel(d)}
                    onClick={() => setFilters({ disciplines: toggle(effective.disciplines, d) })}
                    className={cn(CHIP, 'px-2.5', on ? DISCIPLINE_PILL_ACTIVE[d] : DISCIPLINE_PILL[d])}
                  >
                    {disciplineShort(d)}
                  </button>
                )
              })}
            </div>
          </fieldset>

          <button
            type="button"
            aria-expanded={panelOpen}
            aria-controls={panelId}
            onClick={() => setPanelOpen((v) => !v)}
            className={cn(CHIP, CHIP_IDLE)}
          >
            <SlidersHorizontal className="size-4" aria-hidden="true" />
            Filtros
            {active > 0 && <span className="rounded-sm bg-primary px-1.5 text-xs text-primary-foreground">{active}</span>}
          </button>

          {!readonly && (
            <Button variant="outline" className="ml-auto" onClick={() => setAutoOpen(true)}>
              <Wand2 className="w-4 h-4 mr-2" aria-hidden="true" />
              Gerar agenda automática
            </Button>
          )}
        </div>

        <fieldset className="min-w-0">
          <legend className="sr-only">Atalhos</legend>
          <div className="flex flex-wrap gap-1.5">
            {([
              ['noTime', 'Sem horário'],
              ['next2h', 'Próximas 2 h'],
              ...(readonly ? [] : [['conflicts', 'Conflitos'] as const]),
            ] as const).map(([key, label]) => (
              <button
                key={key}
                type="button"
                aria-pressed={effective[key]}
                onClick={() => setFilters({ [key]: !effective[key] })}
                className={cn(CHIP, effective[key] ? CHIP_ON : CHIP_IDLE)}
              >
                {label}
              </button>
            ))}
          </div>
        </fieldset>

        {panelOpen && (
          <div id={panelId} className="space-y-3 rounded-lg border border-border bg-card p-3">
            <fieldset className="min-w-0">
              <legend className="mb-1 text-xs font-medium">Categoria</legend>
              <div className="flex flex-wrap gap-1.5">
                {categories.map((c) => {
                  const on = effective.categories.includes(c.id)
                  return (
                    <button
                      key={c.id}
                      type="button"
                      aria-pressed={on}
                      onClick={() => setFilters({ categories: toggle(effective.categories, c.id) })}
                      className={cn(CHIP, on ? CHIP_ON : CHIP_IDLE)}
                    >
                      {c.name}
                    </button>
                  )
                })}
              </div>
            </fieldset>

            <ChoiceGroup
              legend="Situação"
              options={STATUS_OPTIONS}
              value={effective.status}
              onChange={(status) => setFilters({ status })}
            />

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <Field label="Dia">
                {(c) => (
                  <select {...c} value={effective.day} onChange={(e) => setFilters({ day: e.target.value })} className={FIELD_CONTROL_CLASS}>
                    <option value="">Todos os dias</option>
                    {days.map((d) => (
                      <option key={d} value={d}>
                        {new Date(`${d}T12:00:00`).toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit' })}
                      </option>
                    ))}
                  </select>
                )}
              </Field>
              <Field label="Horário de" error={rangeError}>
                {(c) => <Input {...c} type="time" value={filters.from} onChange={(e) => setFilters({ from: e.target.value })} />}
              </Field>
              <Field label="Horário até">
                {(c) => <Input {...c} type="time" value={filters.to} onChange={(e) => setFilters({ to: e.target.value })} />}
              </Field>
              <Field label="Quadra">
                {(c) => (
                  <select {...c} value={effective.court} onChange={(e) => setFilters({ court: e.target.value })} className={FIELD_CONTROL_CLASS}>
                    <option value="">Todas as quadras</option>
                    {courts.map((n) => <option key={n} value={String(n)}>Quadra {n}</option>)}
                  </select>
                )}
              </Field>
            </div>
          </div>
        )}

        {!readonly && (removableFiltered.length > 0 || selectedIds.length > 0) && (
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setSelected(new Set(removableFiltered.map((m) => m.id)))}
              disabled={removableFiltered.length === 0}
            >
              Selecionar {active > 0 ? 'as filtradas' : 'todas'} com horário ({removableFiltered.length})
            </Button>
            {selectedIds.length > 0 && (
              <>
                <Button variant="ghost" size="sm" onClick={() => setSelected(new Set())}>Limpar seleção</Button>
                <Button variant="destructive" size="sm" onClick={() => setClearOpen(true)}>
                  <Trash2 className="size-4 mr-1.5" aria-hidden="true" />
                  Remover horários ({selectedIds.length})
                </Button>
              </>
            )}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
          {/* role="status" (já é polite): um aria-live aqui impede o fundo dos diálogos de ficar inerte. */}
          {!isPending && !isError && <span role="status">{filtered.length} de {flatMatches.length} partidas</span>}
          {active > 0 && (
            <Button variant="ghost" size="sm" onClick={clearFilters}>Limpar filtros</Button>
          )}
        </div>
      </div>)}

      {wrapDay(isPending ? (
        <div className="space-y-2" role="status" aria-label="Carregando agenda">
          <Skeleton className="h-16 w-full" /><Skeleton className="h-16 w-full" /><Skeleton className="h-16 w-full" />
        </div>
      ) : isError ? (
        <div className="space-y-3">
          <ErrorNotice>Não foi possível carregar a agenda: {error.message}</ErrorNotice>
          <Button variant="outline" onClick={() => void refetch()}>Tentar de novo</Button>
        </div>
      ) : Object.entries(grouped).length === 0 ? (
        <div className="rounded-lg border border-dashed border-border p-12 text-center text-muted-foreground">
          <CalendarClock className="w-8 h-8 mx-auto mb-3 opacity-30" aria-hidden="true" />
          <p className="font-medium">{active > 0 ? 'Nenhuma partida com esses filtros' : 'Nenhuma partida encontrada'}</p>
          {active > 0 && <Button variant="outline" className="mt-3" onClick={clearFilters}>Limpar filtros</Button>}
        </div>
      ) : (
        Object.entries(grouped).map(([dateLabel, dayMatches]) => (
          <div key={dateLabel} className="space-y-2">
            <h3 className="px-1 font-sans text-sm font-semibold text-muted-foreground first-letter:uppercase">
              {dateLabel}
            </h3>
            <div className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-card">
              {dayMatches.map((match) => {
                const p1 = getAthleteLabel(match.registration1Id, match.registrations)
                const p2 = getAthleteLabel(match.registration2Id, match.registrations)
                const status = statusLabel[match.status] ?? statusLabel.pending
                const disciplineColor = DISCIPLINE_PILL[match.category.discipline] ?? 'bg-muted text-muted-foreground'
                const sets = setsOf(match.id, setRows ?? [])
                const winner = matchWinner(match, sets)

                return (
                  // Linha de partida (docs/DESIGN.md): horário e quadra à esquerda; categoria, fase e status
                  // numa linha; os dois lados embaixo, sem truncar nomes no celular.
                  <div key={match.id} className="grid grid-cols-[3.5rem_minmax(0,1fr)_auto] items-start gap-x-3 gap-y-1 px-4 py-3 transition-colors hover:bg-muted/30">
                    <div className="row-span-2">
                      {match.scheduledAt ? (
                        <>
                          <p className="font-heading text-lg font-bold leading-tight tabular-nums">
                            {new Date(match.scheduledAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
                          </p>
                          {(match.registration1Id === null || match.registration2Id === null) && (
                            <p className="text-xs text-muted-foreground">Previsto</p>
                          )}
                          {match.courtNumber && (
                            <p className="text-xs text-muted-foreground">Quadra {match.courtNumber}</p>
                          )}
                        </>
                      ) : (
                        <p className="text-xs text-muted-foreground">
                          <span aria-hidden="true">—</span>
                          <span className="sr-only">Sem horário</span>
                        </p>
                      )}
                      {!readonly && removable(match) && (
                        <label className="mt-1 inline-flex size-6 cursor-pointer items-center justify-center">
                          <input
                            type="checkbox"
                            aria-label={`Selecionar para remover o horário: ${p1} contra ${p2}`}
                            checked={selected.has(match.id)}
                            onChange={() => toggleSelected(match.id)}
                            className="size-4 accent-primary"
                          />
                        </label>
                      )}
                    </div>

                    <p className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                      <span aria-hidden="true" className={cn('inline-flex h-5.5 items-center rounded-sm px-1.5 font-bold', disciplineColor)}>
                        {disciplineShort(match.category.discipline)}
                      </span>
                      <span className="min-w-0 break-words">{match.category.name} · {match.roundLabel ?? getRoundLabel(match.round)}</span>
                      {conflictIds.has(match.id) && (
                        <span className="inline-flex items-center gap-1 rounded-sm border border-destructive/40 px-1.5 font-semibold text-destructive">
                          <AlertTriangle className="size-3" aria-hidden="true" />
                          Possível conflito
                        </span>
                      )}
                    </p>

                    <div className="flex items-center gap-1.5 justify-self-end pt-0.5">
                      <div aria-hidden="true" className={cn('size-1.5 rounded-full', status.dot)} />
                      <span className="text-xs text-muted-foreground">{status.label}</span>
                    </div>

                    <p className={cn('min-w-0 break-words leading-snug', readonly ? 'col-span-2' : undefined)}>
                      <span className={winner === 1 ? 'text-foreground' : winner === 2 ? 'text-muted-foreground' : undefined}>
                        <SideNames regId={match.registration1Id} regs={match.registrations} href={playerHref} strong={winner === 1} />
                        {winner === 1 && <span className="sr-only"> (vencedor)</span>}
                      </span>
                      {/* Espaço inseparável antes do ×: ele abre a linha seguinte em vez de ficar sozinho no fim. */}
                      <span className="text-muted-foreground">{' × '}</span>
                      <span className={winner === 2 ? 'text-foreground' : winner === 1 ? 'text-muted-foreground' : undefined}>
                        <SideNames regId={match.registration2Id} regs={match.registrations} href={playerHref} strong={winner === 2} />
                        {winner === 2 && <span className="sr-only"> (vencedor)</span>}
                      </span>
                    </p>

                    {(sets.length > 0 || (match.status === 'walkover' && match.registration1Id !== null && match.registration2Id !== null)) && (
                      <p className="col-span-2 col-start-2 font-heading text-base font-semibold tabular-nums">
                        {sets.length > 0 ? <span aria-label="Placar">{sets.map((s) => `${s.score1}-${s.score2}`).join(' · ')}</span> : 'W.O.'}
                        {match.status === 'retired' && <span className="ml-2 text-xs font-normal text-muted-foreground">Desistência</span>}
                      </p>
                    )}

                    {!readonly && (
                      <button
                        type="button"
                        aria-label={`Agendar partida: ${p1} contra ${p2}`}
                        title="Agendar partida"
                        onClick={() => {
                          setSelectedMatch({ ...match })
                          setSelectedP1(p1)
                          setSelectedP2(p2)
                        }}
                        className="inline-flex size-(--control-h) items-center justify-center justify-self-end rounded-md transition-colors hover:bg-muted"
                      >
                        <Pencil className="w-3.5 h-3.5 text-muted-foreground" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                )
              })}
            </div>
          </div>
        ))
      ))}

      {!readonly && (
        <AutoScheduleDialog
          tournamentId={tournamentId}
          defaultStartDate={defaultStartDate}
          roundsByCategory={roundsByCategory}
          open={autoOpen}
          onClose={() => setAutoOpen(false)}
        />
      )}

      {!readonly && (
        <ClearScheduleDialog
          tournamentId={tournamentId}
          matchIds={selectedIds}
          open={clearOpen && selectedIds.length > 0}
          onClose={() => setClearOpen(false)}
          onDone={() => setSelected(new Set())}
        />
      )}

      {!readonly && selectedMatch && (
        <ScheduleDialog
          match={selectedMatch}
          open={!!selectedMatch}
          onClose={() => setSelectedMatch(null)}
          player1Name={selectedP1}
          player2Name={selectedP2}
          drawId={selectedMatch.drawId}
        />
      )}
    </Tabs>
  )
}
