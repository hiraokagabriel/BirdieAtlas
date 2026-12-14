'use client'

import { CategoryPicker } from '@/components/shared/category-picker'
import { useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { API_URL, apiFetch } from '@/lib/api'
import { LevelBadge } from '@/components/public/level-badge'
import { KindBadge } from '@/components/shared/kind-badge'
import { BracketDraw } from '@/components/bracket/bracket-draw'
import { BracketSkeleton } from '@/components/bracket/bracket-tree'
import { ErrorNotice, EmptyNotice } from '@/components/public/notices'
import { ScheduleView } from '@/components/bracket/schedule-view'
import { LiveNow } from '@/components/live/live-now'
import { useLiveMatches } from '@/components/live/use-live-matches'
import { CheckCircle2, Clock, Lock } from 'lucide-react'
import { Calendar, MapPin, Users, User } from '@/components/icons/ba'
import { DISCIPLINE_PILL, disciplineShort } from '@/lib/discipline'
import { formatDateRange } from '@/lib/format'
import { disciplineLabel, isDoublesDiscipline } from '@/lib/labels'
import { cn } from '@/lib/utils'
import { StatusBadge } from '@/components/public/status-badge'
import { INLINE_LINK, ROWS } from '@/components/public/rows'
import { BackLink } from '@/components/public/back-link'
import { PlayerSearch } from '@/components/public/player-search'
import { PrintButton } from '@/components/shared/print-button'
import { ShareControl } from '@/components/shared/share-control'
import { shareImageFilename, shareImagePath } from '@/lib/share'
import { profilePath } from '@/lib/profile'
import { useProfileSlug } from '@/lib/use-profile-slug'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { BrandScope } from '@/components/branding/brand-scope'
import type { TournamentBranding } from '@birdie-atlas/validators'

/** Dados vindos do servidor (page.tsx) para o controle de compartilhar. */
export type TournamentShare = { title: string; text: string }

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------
type Tournament = {
  id: string; name: string; slug: string; status: string; level: string
  startDate: string; endDate: string
  city: string | null; state: string | null; location: string | null
  branding?: TournamentBranding | null
}
type CategorySummary = {
  id: string; name: string; discipline: string; drawType: string
  registrationCount: number; athleteCount: number
  matchCount: number; completedMatchCount: number
  hasPublishedDraw: boolean
}
type PublicSummary = {
  tournament: Tournament
  categories: CategorySummary[]
  stats: { totalCategories: number; totalAthletes: number; totalMatches: number; completedMatches: number }
}
type Draw   = { id: string; published: boolean; config?: { groupCount?: number; advancePerGroup?: number; rounds?: number } | null }
type Match  = {
  id: string; round: number; position: number; status: string
  registration1Id: string | null; registration2Id: string | null
  nextMatchId: string | null; scheduledAt: string | null; courtNumber: number | null
}
type Registration = {
  id: string; athleteId: string | null; athlete2Id: string | null
  seed: number | null; rankingPointsAtEntry: number | null
  status: 'pending' | 'approved'
  athleteName: string | null; athlete2Name: string | null
  /** Vaga aberta: "Campeão de <categoria>" até o campeão ser definido. */
  qualifierLabel?: string | null
}
type MatchResult = { matchId: string; setNumber: number; score1: number; score2: number }

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

// ---------------------------------------------------------------------------
// Skeleton
// ---------------------------------------------------------------------------
function PageSkeleton() {
  return (
    <div role="status" aria-busy="true" className="space-y-6 motion-safe:animate-pulse">
      <span className="sr-only">Carregando torneio…</span>
      <div className="space-y-3">
        <div className="h-11 w-20 rounded-sm bg-muted" />
        <div className="h-9 w-72 max-w-full rounded-sm bg-muted" />
        <div className="h-5 w-96 max-w-full rounded-sm bg-muted" />
      </div>
      <div className="h-11 w-80 max-w-full rounded-sm bg-muted" />
      <div className="h-64 rounded-lg border border-border bg-card" />
    </div>
  )
}

// ---------------------------------------------------------------------------
// Página 404
// ---------------------------------------------------------------------------
function NotFound() {
  const perfil = useProfileSlug()
  return (
    <div className="space-y-3">
      <BackLink perfil={perfil} />
      <h1 className="font-heading text-3xl font-bold leading-tight">Torneio não encontrado</h1>
      <p className="max-w-prose text-muted-foreground">
        O link que você acessou não corresponde a nenhum torneio. Confira o endereço ou busque o torneio na página inicial.
      </p>
      <Link href={`${profilePath(perfil)}#busca`} className="inline-flex h-11 items-center rounded-md bg-primary px-4 font-semibold text-primary-foreground transition-colors hover:bg-primary-strong">
        Buscar torneios e atletas
      </Link>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Lista de Inscritos por categoria
// ---------------------------------------------------------------------------
function RegistrationsList({ categoryId, isDoubles, slug }: { categoryId: string; isDoubles: boolean; slug: string }) {
  const perfil = useProfileSlug()
  const [regs, setRegs]       = useState<Registration[] | null>(null)
  const [error, setError]     = useState<string | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    // Troca rápida de categoria: a resposta de uma categoria antiga não sobrescreve a atual.
    let cancelled = false
    setLoading(true)
    setError(null)
    apiFetch<Registration[]>(`/tournaments/categories/${categoryId}/registrations`)
      .then((data) => { if (!cancelled) setRegs(data) })
      .catch((err: unknown) => { if (!cancelled) setError(err instanceof Error ? err.message : 'Erro inesperado.') })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [categoryId])

  if (loading) return (
    <div role="status" aria-busy="true" className="space-y-2 motion-safe:animate-pulse">
      <span className="sr-only">Carregando inscritos…</span>
      {Array.from({ length: 4 }).map((_, i) => (
        <div key={i} className="h-14 rounded-lg bg-muted" />
      ))}
    </div>
  )

  if (error) return <ErrorNotice>Não foi possível carregar os inscritos: {error}</ErrorNotice>

  if (!regs?.length) return (
    <EmptyNotice>Nenhum inscrito ainda. Os nomes aparecem aqui assim que houver inscrições nesta categoria.</EmptyNotice>
  )

  const isOpenSlot = (r: Registration) => r.athleteId === null && !!r.qualifierLabel
  const confirmed = regs.filter((r) => r.status === 'approved' && !isOpenSlot(r))
  const openSlots = regs.filter(isOpenSlot)
  const pending   = regs.filter((r) => r.status === 'pending' && !isOpenSlot(r))

  // Inscrito aprovado leva às partidas dele no torneio; pendente ainda não está na chave.
  const playerLink = (athleteId: string | null, name: string | null, status: string) =>
    athleteId && name && status === 'approved'
      // Cor de link e alvo de 44 px (o toque no celular não tem hover).
      ? <Link href={profilePath(perfil, `/t/${slug}/jogador/${athleteId}`)} className={`inline-flex min-h-11 items-center text-primary underline-offset-4 hover:underline ${INLINE_LINK}`}>{name}</Link>
      : (name ?? '—')

  const renderRow = (r: Registration) => (
    <li key={r.id} className="flex min-h-14 items-center gap-3 px-4 py-2">
      {isDoubles
        ? <Users className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        : <User  className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />}
      <span className="min-w-0 flex-1 break-words font-medium">
        {r.athleteId === null && r.qualifierLabel
          ? <>{r.qualifierLabel} <span className="font-normal text-muted-foreground">— a definir</span></>
          : playerLink(r.athleteId, r.athleteName, r.status)}
        {isDoubles && r.athleteId !== null && <> & {playerLink(r.athlete2Id, r.athlete2Name, r.status)}</>}
      </span>
      {r.seed != null && (
        <span className="inline-flex h-5.5 items-center rounded-sm bg-muted px-1.5 text-xs font-semibold tabular-nums text-muted-foreground">
          <span className="sr-only">Cabeça de chave </span>#{r.seed}
        </span>
      )}
      {r.status === 'approved' && !isOpenSlot(r)
        ? <CheckCircle2 className="size-4 shrink-0 text-success" aria-hidden="true" />
        : <Clock        className={cn('size-4 shrink-0', isOpenSlot(r) ? 'text-muted-foreground' : 'text-warning')} aria-hidden="true" />}
      <span className="sr-only">{isOpenSlot(r) ? 'Vaga a definir' : r.status === 'approved' ? 'Inscrição aprovada' : 'Inscrição pendente'}</span>
    </li>
  )

  return (
    <div className="space-y-6">
      {confirmed.length > 0 && (
        <div className="space-y-2">
          <h3 className="font-sans text-sm font-semibold text-muted-foreground">Confirmados ({confirmed.length})</h3>
          <ul className={ROWS}>{confirmed.map(renderRow)}</ul>
        </div>
      )}
      {openSlots.length > 0 && (
        <div className="space-y-2">
          <h3 className="font-sans text-sm font-semibold text-muted-foreground">Vagas a definir ({openSlots.length})</h3>
          <ul className={ROWS}>{openSlots.map(renderRow)}</ul>
        </div>
      )}
      {pending.length > 0 && (
        <div className="space-y-2">
          <h3 className="font-sans text-sm font-semibold text-muted-foreground">Pendentes ({pending.length})</h3>
          <ul className={ROWS}>{pending.map(renderRow)}</ul>
        </div>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Página principal
// ---------------------------------------------------------------------------
type TabValue = 'overview' | 'bracket' | 'registrations' | 'schedule'

export function TournamentView({ slug, share, initialCategoryId, initialTab = 'overview' }: {
  slug: string
  share: TournamentShare
  initialCategoryId?: string
  initialTab?: TabValue
}) {
  const perfil = useProfileSlug()
  const [summary, setSummary]   = useState<PublicSummary | null>(null)
  const [notFound, setNotFound] = useState(false)
  const [tab, setTab]           = useState<TabValue>(initialTab)
  const [activeCategoryId, setActiveCategoryId] = useState('')

  // Estado do chaveamento
  const [draw, setDraw]                   = useState<Draw | null>(null)
  const [drawLoaded, setDrawLoaded]       = useState(false)
  const [drawError, setDrawError]         = useState<string | null>(null)
  const [matchList, setMatchList]         = useState<Match[]>([])
  const [registrations, setRegistrations] = useState<Registration[]>([])
  const [results, setResults]             = useState<MatchResult[]>([])

  // Placar ao vivo: só enquanto o torneio está em andamento. Partida encerrada recarrega chave e resumo.
  const [refreshTick, setRefreshTick] = useState(0)
  const tournamentId = summary?.tournament.id ?? null
  const isLiveTournament = summary?.tournament.status === 'in_progress'
  const liveState = useLiveMatches(isLiveTournament ? tournamentId : null, {
    onMatchEnded: () => setRefreshTick((tick) => tick + 1),
  })
  const liveByMatchId = useMemo(() => new Map(liveState.matches.map((m) => [m.matchId, m])), [liveState.matches])
  const loadedCategoryRef = useRef('')

  // 1. Busca torneio pelo slug, depois o summary
  useEffect(() => {
    apiFetch<Tournament>(`/tournaments/by-slug/${slug}`)
      .then((t) => apiFetch<PublicSummary>(`/tournaments/${t.id}/public-summary`).then(setSummary))
      .catch(() => setNotFound(true))
  }, [slug])

  // 1b. Partida encerrada ao vivo: atualiza contagens e progresso sem trocar a tela por skeleton
  useEffect(() => {
    if (refreshTick === 0 || !tournamentId) return
    apiFetch<PublicSummary>(`/tournaments/${tournamentId}/public-summary`).then(setSummary).catch(() => undefined)
  }, [refreshTick, tournamentId])

  // 2. Define categoria ativa inicial
  useEffect(() => {
    if (!summary?.categories.length || activeCategoryId) return
    // Categoria pedida na URL (se existir neste torneio); senão, a primeira.
    const wanted = summary.categories.find((c) => c.id === initialCategoryId)
    setActiveCategoryId((wanted ?? summary.categories[0]).id)
  }, [summary, activeCategoryId, initialCategoryId])

  // 3. Carrega draw da categoria ativa
  useEffect(() => {
    if (!activeCategoryId) return
    // Recarga por partida encerrada é silenciosa; trocar de categoria mostra o skeleton.
    const isRefresh = loadedCategoryRef.current === activeCategoryId
    if (!isRefresh) {
      setDrawLoaded(false)
      setDrawError(null)
    }
    let cancelled = false
    Promise.all([
      apiFetch<Draw[]>(`/tournaments/categories/${activeCategoryId}/draws`),
      apiFetch<Registration[]>(`/tournaments/categories/${activeCategoryId}/registrations`),
    ]).then(async ([drawList, regs]) => {
      if (cancelled) return
      setRegistrations(regs)
      if (!drawList.length || !drawList[0].published) {
        setDraw(null); setMatchList([]); loadedCategoryRef.current = activeCategoryId; setDrawLoaded(true); return
      }
      const d = drawList[0]
      const mList = await apiFetch<Match[]>(`/draws/${d.id}/matches`)
      const allResults = await Promise.all(
        mList.map((m) => apiFetch<MatchResult[]>(`/draws/matches/${m.id}/result`))
      )
      if (cancelled) return
      setDraw(d)
      setMatchList(mList)
      setResults(allResults.flat())
      loadedCategoryRef.current = activeCategoryId
      setDrawLoaded(true)
    }).catch((err: unknown) => {
      if (cancelled || isRefresh) return
      setDrawError(err instanceof Error ? err.message : 'Erro inesperado.')
      setDrawLoaded(true)
    })
    return () => { cancelled = true }
  }, [activeCategoryId, refreshTick])

  // ---------------------------------------------------------------------------
  // Render states
  // ---------------------------------------------------------------------------
  if (notFound) return <NotFound />
  if (!summary)  return <PageSkeleton />

  const { tournament, categories, stats } = summary
  const activeCategory = categories.find((c) => c.id === activeCategoryId)
  const progressPct    = stats.totalMatches > 0
    ? Math.round((stats.completedMatches / stats.totalMatches) * 100)
    : 0

  const logoId = tournament.branding?.logoImageId
  return (
    <BrandScope id={tournament.id} branding={tournament.branding}>
    <div className="space-y-6">

      <header className="space-y-3">
        <BackLink perfil={perfil} />
        <div className="flex items-center gap-3">
          {logoId && (
            // eslint-disable-next-line @next/next/no-img-element -- logo do campeonato, já comprimido no envio
            <img src={`${API_URL}/images/${logoId}`} alt={`Logo de ${tournament.name}`} className="size-14 shrink-0 rounded-lg object-contain md:size-16" />
          )}
          <h1 className="font-heading text-3xl font-bold leading-tight md:text-4xl">{tournament.name}</h1>
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-muted-foreground">
          <StatusBadge status={tournament.status} />
          <span className="flex items-center gap-1.5">
            <LevelBadge level={tournament.level} className="bg-muted text-muted-foreground" />
            <KindBadge kind={(tournament as { kind?: string }).kind} />
          </span>
          <span className="flex items-center gap-1.5">
            <Calendar className="size-4 shrink-0" aria-hidden="true" />
            {formatDateRange(tournament.startDate, tournament.endDate)}
          </span>
          {tournament.city && (
            <span className="flex items-center gap-1.5">
              <MapPin className="size-4 shrink-0" aria-hidden="true" />
              {tournament.location ? `${tournament.location} · ` : ''}{[tournament.city, tournament.state].filter(Boolean).join(', ')}
            </span>
          )}
          <span>
            {plural(stats.totalCategories, 'categoria', 'categorias')} · {plural(stats.totalAthletes, 'atleta', 'atletas')}
          </span>
        </div>

        {/* Regra da Próxima Ação: o jogador acha as próprias partidas no primeiro viewport. */}
        <PlayerSearch tournamentId={tournament.id} slug={slug} />

        {/* Progresso numa linha fina, sem número-herói (docs/DESIGN.md, Don'ts). */}
        {stats.totalMatches > 0 && (
          <div className="max-w-md space-y-1.5 print:hidden">
            <div className="flex items-center justify-between gap-3 text-xs text-muted-foreground">
              <span>Partidas concluídas</span>
              <span className="font-medium tabular-nums">{stats.completedMatches} / {stats.totalMatches} ({progressPct}%)</span>
            </div>
            <div
              role="progressbar"
              aria-label="Progresso das partidas"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={progressPct}
              aria-valuetext={`${stats.completedMatches} de ${stats.totalMatches} partidas`}
              className="h-1.5 overflow-hidden rounded-full bg-muted"
            >
              <div className="h-full rounded-full bg-primary transition-[width] duration-200" style={{ width: `${progressPct}%` }} />
            </div>
          </div>
        )}

        <ShareControl
          className="print:hidden"
          title={share.title}
          text={share.text}
          images={[
            { label: 'Baixar imagem', href: shareImagePath(profilePath(perfil, `/t/${slug}`), { download: '1' }), filename: shareImageFilename(tournament.name) },
            ...(tournament.status === 'completed'
              ? [{
                  label: 'Baixar imagem (story)',
                  href: shareImagePath(profilePath(perfil, `/t/${slug}`), { format: 'portrait', download: '1' }),
                  filename: shareImageFilename(tournament.name, 'story'),
                }]
              : []),
            // Todos os pódios numa imagem só (a story mostra até 3 categorias); com uma categoria, seria igual à story.
            ...(tournament.status === 'completed' && categories.length > 1
              ? [{
                  label: 'Baixar imagem com todos os pódios',
                  href: shareImagePath(profilePath(perfil, `/t/${slug}`), { format: 'podiums', download: '1' }),
                  filename: shareImageFilename(tournament.name, 'podios'),
                }]
              : []),
            // PDF em páginas 9:16 (tela de celular em pé), com todas as categorias.
            ...(tournament.status === 'completed' && categories.length > 0
              ? [{
                  label: 'Baixar pódios em PDF (celular)',
                  href: `${profilePath(perfil, `/t/${slug}`)}/podios-pdf?download=1`,
                  filename: shareImageFilename(tournament.name, 'podios').replace(/\.png$/, '.pdf'),
                }]
              : []),
          ]}
        />
      </header>

      {/* AO VIVO */}
      {isLiveTournament && <div className="print:hidden"><LiveNow state={liveState} /></div>}

      <Tabs value={tab} onValueChange={(value) => setTab(value as TabValue)} className="space-y-8">
      {/* TABS */}
      <TabsList aria-label="Seções do torneio" className="gap-1 print:hidden">
        <TabsTrigger value="overview" className="font-semibold">Visão geral</TabsTrigger>
        <TabsTrigger value="bracket" className="font-semibold">Chaveamento</TabsTrigger>
        <TabsTrigger value="registrations" className="font-semibold">Inscritos</TabsTrigger>
        <TabsTrigger value="schedule" className="font-semibold">Agenda</TabsTrigger>
      </TabsList>

      {/* SELETOR DE CATEGORIA */}
      {(tab === 'bracket' || tab === 'registrations') && categories.length > 1 && (
        <CategoryPicker
          className="print:hidden"
          categories={categories}
          value={activeCategoryId}
          onChange={setActiveCategoryId}
          optionClassName="px-4"
        />
      )}

      {/* TAB: VISÃO GERAL — números do torneio e todos os jogos em ordem cronológica, uma aba por dia */}
      <TabsContent value="overview" className="mt-0 space-y-6">
        <h2 className="sr-only">Visão geral</h2>
        {/* Categorias e atletas já estão no cabeçalho; aqui só o andamento, em linha (sem grade de cartões). */}
        <dl className="flex flex-wrap gap-x-6 gap-y-1 border-y border-border py-3 text-sm">
          {[
            ['Jogos concluídos', `${stats.completedMatches} de ${stats.totalMatches}`],
            ...(isLiveTournament ? [['Ao vivo agora', String(liveState.matches.length)]] : [['Jogos restantes', String(stats.totalMatches - stats.completedMatches)]]),
          ].map(([label, value]) => (
            <div key={label} className="flex items-baseline gap-2">
              <dt className="text-muted-foreground">{label}</dt>
              <dd className="font-heading text-lg font-semibold tabular-nums">{value}</dd>
            </div>
          ))}
        </dl>
        <section aria-labelledby="jogos-cronologicos" className="space-y-3">
          <h3 id="jogos-cronologicos" className="font-heading text-xl font-semibold">Jogos em ordem cronológica</h3>
          <ScheduleView
            tournamentId={tournament.id}
            categories={categories}
            readonly
            dayTabs
            playerHref={(id) => profilePath(perfil, `/t/${slug}/jogador/${id}`)}
          />
        </section>
      </TabsContent>

      {/* TAB: CHAVEAMENTO */}
      <TabsContent value="bracket" className="mt-0 space-y-0">
        <h2 className="sr-only">Chaveamento</h2>
        <div className="print-bracket-page min-w-0 space-y-3">
          {activeCategory && (
            <p className="hidden font-heading text-xl font-semibold print:block">{activeCategory.name}</p>
          )}
          {drawLoaded && draw && !drawError && (
            <div className="flex flex-wrap items-center justify-end gap-x-4 gap-y-2 print:hidden">
              <Link href={profilePath(perfil, `/t/${tournament.slug}/chaves`)} className="flex min-h-(--control-h) items-center text-sm font-medium text-primary underline underline-offset-4">
                Todas as chaves em PDF
              </Link>
              <PrintButton />
            </div>
          )}
          {!drawLoaded ? (
            <div className="rounded-lg border border-border bg-card"><BracketSkeleton /></div>
          ) : drawError ? (
            <ErrorNotice>Não foi possível carregar a chave: {drawError}</ErrorNotice>
          ) : !draw ? (
            <EmptyNotice>
              <Lock className="mx-auto mb-2 size-6 opacity-40" aria-hidden="true" />
              <span className="block font-medium text-foreground">Chave ainda não sorteada</span>
              O chaveamento desta categoria ainda não foi publicado.
            </EmptyNotice>
          ) : (
            <BracketDraw
              matches={matchList}
              registrations={registrations}
              results={results}
              activeCategory={activeCategory}
              drawId={draw.id}
              drawType={activeCategory?.drawType}
              {...(draw.config?.advancePerGroup ? { advancePerGroup: draw.config.advancePerGroup } : {})}
              readonly
              mirrorPrint
              live={liveByMatchId}
            />
          )}
        </div>
      </TabsContent>

      {/* TAB: INSCRITOS */}
      <TabsContent value="registrations" className="mt-0">
      <h2 className="sr-only">Inscritos</h2>
      {activeCategory && (
        <div className="space-y-4">
          <div className="flex items-center gap-3 flex-wrap">
            <span className="flex items-center gap-2 text-sm font-semibold">
              <span aria-hidden="true" className={cn('inline-flex h-5.5 items-center rounded-sm px-1.5 text-xs font-bold', DISCIPLINE_PILL[activeCategory.discipline])}>
                {disciplineShort(activeCategory.discipline)}
              </span>
              {disciplineLabel(activeCategory.discipline)}
            </span>
            <span className="text-sm text-muted-foreground">
              {activeCategory.registrationCount} inscri{activeCategory.registrationCount !== 1 ? 'ções' : 'ção'}
              {' · '}
              {activeCategory.athleteCount} atleta{activeCategory.athleteCount !== 1 ? 's' : ''}
            </span>
            {activeCategory.hasPublishedDraw && (
              <span className="flex items-center gap-1 text-xs font-medium text-success">
                <CheckCircle2 className="size-3.5" aria-hidden="true" />
                Chave publicada
              </span>
            )}
          </div>
          <RegistrationsList categoryId={activeCategory.id} isDoubles={isDoublesDiscipline(activeCategory.discipline)} slug={tournament.slug} />
        </div>
      )}
      </TabsContent>

      {/* TAB: AGENDA */}
      <TabsContent value="schedule" className="mt-0">
        <h2 className="sr-only">Agenda</h2>
        <ScheduleView
          tournamentId={tournament.id}
          categories={categories}
          readonly
          playerHref={(id) => profilePath(perfil, `/t/${slug}/jogador/${id}`)}
        />
      </TabsContent>
      </Tabs>

    </div>
    </BrandScope>
  )
}
