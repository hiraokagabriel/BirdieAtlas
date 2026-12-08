'use client'

import { profilePath } from '@/lib/profile'
import { useProfileSlug } from '@/lib/use-profile-slug'
import type { CategoryDrawConfig, RoundScoring } from '@birdie-atlas/validators'
import { formatDateRange } from '@/lib/format'
import { use, useCallback, useEffect, useState } from 'react'
import { canTransitionTournament, type TournamentLevel, type TournamentStatus } from '@birdie-atlas/validators'
import { apiFetch } from '@/lib/api'
import { BracketView } from '@/components/bracket/bracket-view'
import { ScheduleView } from '@/components/bracket/schedule-view'
import { RegistrationsTab } from '@/components/tournament/registrations-tab'
import { FinalizeTournamentModal } from '@/components/tournament/finalize-tournament-modal'
import { ExportCsvButton } from '@/components/shared/export-csv-button'
import { TournamentSetupTab } from '@/components/tournament/tournament-setup-tab'
import { KindBadge } from '@/components/shared/kind-badge'
import { TournamentStatusActions } from '@/components/tournament/tournament-status-actions'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useDocumentTitle } from '@/hooks/use-document-title'
import { ExternalLink, ChevronLeft, Flag, RotateCcw, Settings } from 'lucide-react'
import { Calendar, MapPin } from '@/components/icons/ba'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useQueryClient } from '@tanstack/react-query'
import { ImportTournamentDialog } from '@/components/tournament/import-tournament-dialog'
import { TournamentToolsDialog, VisibilityButton } from '@/components/tournament/tournament-tools'

type Tournament = {
  id: string; name: string; slug: string; status: TournamentStatus; level: TournamentLevel
  startDate: string; endDate: string; city: string; state: string; location: string
  pointsAwarded: boolean; tenantId: string; kind: 'official' | 'friendly'; hidden?: boolean
}
type Category = {
  id: string; name: string; discipline: string; drawType: string; seedCount: number; maxEntries: number | null
  pointsPerSet: number; setPointCap: number; setsToWin: number; drawConfig: CategoryDrawConfig | null; roundScoring?: RoundScoring | null
}

const statusMap: Record<string, { label: string; color: string }> = {
  draft:                { label: 'Rascunho',             color: 'bg-muted text-muted-foreground' },
  registration_open:   { label: 'Inscrições abertas',    color: 'bg-info/10 text-info' },
  registration_closed: { label: 'Inscrições encerradas', color: 'bg-warning/10 text-warning' },
  in_progress:         { label: 'Em andamento',          color: 'bg-success/10 text-success' },
  completed:           { label: 'Encerrado',             color: 'bg-muted text-muted-foreground' },
  cancelled:           { label: 'Cancelado',             color: 'bg-destructive/10 text-destructive' },
}

export default function TournamentPage({ params }: { params: Promise<{ tournamentId: string }> }) {
  const { tournamentId } = use(params)
  const perfil = useProfileSlug()
  const router = useRouter()
  const queryClient = useQueryClient()
  const [tournament, setTournament] = useState<Tournament | null>(null)
  const [categories, setCategories] = useState<Category[]>([])
  const [tab, setTab] = useState<'registrations' | 'bracket' | 'schedule' | 'setup'>('registrations')
  // Link filtrado reabre na Agenda: a aba vive em ?aba=agenda (lida ao montar, gravada ao trocar).
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get('aba') === 'agenda') setTab('schedule')
  }, [])
  const changeTab = (value: typeof tab) => {
    setTab(value)
    const p = new URLSearchParams(window.location.search)
    if (value === 'schedule') p.set('aba', 'agenda'); else p.delete('aba')
    const qs = p.toString()
    window.history.replaceState(null, '', qs ? `${window.location.pathname}?${qs}` : window.location.pathname)
  }
  const [finalizeOpen, setFinalizeOpen] = useState(false)
  const [reopening, setReopening] = useState(false)
  const [reordering, setReordering] = useState(false)
  const [reorderError, setReorderError] = useState<string | null>(null)

  const fetchTournament = useCallback(() => {
    apiFetch<Tournament>(`/tournaments/${tournamentId}`)
      .then((t) => {
        setTournament(t)
        return apiFetch<Category[]>(`/tournaments/${t.id}/categories`)
      })
      .then(setCategories)
      .catch(() => router.push(profilePath(perfil, '/admin/tournaments')))
  }, [tournamentId, router, perfil])

  useEffect(() => { fetchTournament() }, [fetchTournament])

  // Reordena as classes da grade de categorias: mostra a nova ordem na hora e volta à do servidor se falhar.
  async function reorderCategories(orderedIds: string[]) {
    if (!tournament) return
    const byId = new Map(categories.map((c) => [c.id, c]))
    setCategories(orderedIds.flatMap((id) => byId.get(id) ?? []))
    setReorderError(null)
    setReordering(true)
    try {
      await apiFetch(`/tournaments/${tournament.id}/categories/order`, { method: 'PUT', json: { categoryIds: orderedIds } })
    } catch {
      setReorderError('Não foi possível salvar a nova ordem das classes. Tente de novo.')
      fetchTournament()
    } finally {
      setReordering(false)
    }
  }

  async function handleReopen() {
    if (!tournament) return
    const msg = tournament.pointsAwarded
      ? 'Reabrir o campeonato irá REVERTER os pontos distribuídos nos rankings. Esta ação não pode ser desfeita. Confirmar?'
      : 'Reabrir o campeonato? O status voltará para "Em andamento".'
    if (!confirm(msg)) return
    setReopening(true)
    try {
      await apiFetch(`/tournaments/${tournament.id}/reopen`, { method: 'POST' })
      fetchTournament()
    } finally {
      setReopening(false)
    }
  }

  useDocumentTitle(tournament ? `${tournament.name} · Torneios · Administração` : 'Torneio · Administração')

  if (!tournament) return null

  const status      = statusMap[tournament.status] ?? { label: tournament.status, color: 'bg-muted text-muted-foreground' }
  const isCompleted = tournament.status === 'completed'

  const TABS = [
    { key: 'registrations', label: 'Inscrições' },
    { key: 'bracket',       label: 'Chaveamento' },
    { key: 'schedule',      label: 'Agenda' },
    { key: 'setup',         label: 'Configurações' },
  ] as const

  return (
    <div className="space-y-6">
      <button
        onClick={() => router.push(profilePath(perfil, '/admin/tournaments'))}
        className="inline-flex min-h-(--control-h) items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition-colors"
      >
        <ChevronLeft className="w-4 h-4" />
        Voltar para Torneios
      </button>

      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 space-y-2">
          <div className="flex items-center gap-3 flex-wrap">
            <h2 className="break-words text-2xl">{tournament.name}</h2>
            <span className={`text-xs font-semibold px-2.5 py-1 rounded-sm ${status.color}`}>{status.label}</span>
            <KindBadge kind={tournament.kind} />
            {tournament.hidden && (
              <span className="inline-flex w-fit items-center rounded-sm border border-border bg-secondary px-2 py-0.5 text-xs font-semibold text-secondary-foreground">Oculto do público</span>
            )}
          </div>
          <div className="flex items-center gap-4 text-sm text-muted-foreground flex-wrap">
            <span className="flex items-center gap-1.5">
              <Calendar className="w-3.5 h-3.5" />
              {formatDateRange(tournament.startDate, tournament.endDate)}
            </span>
            {tournament.city && (
              <span className="flex items-center gap-1.5">
                <MapPin className="w-3.5 h-3.5" />
                {tournament.location && `${tournament.location}, `}{tournament.city}/{tournament.state}
              </span>
            )}
          </div>
        </div>

        {/* Celular: uma coluna com botões de largura igual; a partir de sm, uma linha à direita. */}
        <div className="grid w-full grid-cols-1 gap-2 sm:flex sm:w-auto sm:flex-wrap sm:items-center sm:justify-end [&_button]:w-full [&_button]:justify-center sm:[&_button]:w-auto">
          {['draft', 'registration_open', 'registration_closed'].includes(tournament.status) && (
            <ImportTournamentDialog target={{ id: tournament.id, name: tournament.name, onImported: () => { void fetchTournament(); void queryClient.invalidateQueries() } }} />
          )}
          <VisibilityButton tournamentId={tournament.id} hidden={!!tournament.hidden} onChanged={fetchTournament} />
          <TournamentToolsDialog
            tournamentId={tournament.id}
            tournamentName={tournament.name}
            canReplace={!['completed', 'cancelled'].includes(tournament.status) && !tournament.pointsAwarded}
            onChanged={fetchTournament}
          />
          <ExportCsvButton path={`/tournaments/${tournament.id}/results/export.csv`} fallbackName="resultados.csv" label="Exportar resultados" />
          <ExportCsvButton path={`/tournaments/${tournament.id}/schedule/export.csv`} fallbackName="agenda.csv" label="Exportar agenda" />
          {isCompleted && (
            <ExportCsvButton path={`/tournaments/${tournament.id}/standings/export.csv`} fallbackName="classificacao.csv" label="Exportar classificação" />
          )}
          <TournamentStatusActions tournamentId={tournament.id} status={tournament.status} onChanged={fetchTournament} />
          {isCompleted && (
            <button
              onClick={handleReopen}
              disabled={reopening}
              className="inline-flex h-(--control-h) items-center gap-1.5 rounded-md border border-field-border bg-card px-4 text-sm font-semibold transition-colors hover:bg-muted disabled:opacity-50"
            >
              <RotateCcw className="w-4 h-4" />
              {reopening ? 'Reabrindo...' : 'Reabrir campeonato'}
            </button>
          )}
          {canTransitionTournament(tournament.status, 'completed') && (
            <button
              onClick={() => setFinalizeOpen(true)}
              className="inline-flex h-(--control-h) items-center gap-1.5 rounded-md bg-primary px-4 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary-strong"
            >
              <Flag className="w-4 h-4" />
              Encerrar campeonato
            </button>
          )}
        </div>
        <div className="flex w-full flex-wrap items-center gap-x-4">
          <Link
            href={profilePath(perfil, `/t/${tournament.slug}`)}
            target="_blank"
            rel="noopener noreferrer"
            className="flex min-h-(--control-h) items-center gap-1.5 text-sm text-muted-foreground underline underline-offset-4 hover:text-foreground transition-colors"
          >
            <ExternalLink className="w-4 h-4" />
            Página pública
            <span className="sr-only"> (abre em nova aba)</span>
          </Link>
          <Link
            href={profilePath(perfil, `/telao/${tournament.slug}`)}
            target="_blank"
            rel="noopener noreferrer"
            className="flex min-h-(--control-h) items-center gap-1.5 text-sm text-muted-foreground underline underline-offset-4 hover:text-foreground transition-colors"
          >
            <ExternalLink className="w-4 h-4" aria-hidden="true" />
            Telão
            <span className="sr-only"> (abre em nova aba)</span>
          </Link>
          <Link
            href={profilePath(perfil, `/t/${tournament.slug}/sumulas`)}
            target="_blank"
            rel="noopener noreferrer"
            className="flex min-h-(--control-h) items-center gap-1.5 text-sm text-muted-foreground underline underline-offset-4 hover:text-foreground transition-colors"
          >
            <ExternalLink className="w-4 h-4" aria-hidden="true" />
            Súmulas
            <span className="sr-only"> (abre em nova aba)</span>
          </Link>
          <Link
            href={profilePath(perfil, `/t/${tournament.slug}/chaves`)}
            target="_blank"
            rel="noopener noreferrer"
            className="flex min-h-(--control-h) items-center gap-1.5 text-sm text-muted-foreground underline underline-offset-4 hover:text-foreground transition-colors"
          >
            <ExternalLink className="w-4 h-4" aria-hidden="true" />
            Todas as chaves (PDF)
            <span className="sr-only"> (abre em nova aba)</span>
          </Link>
        </div>
      </div>

      <Tabs value={tab} onValueChange={(value) => changeTab(value as typeof tab)}>
        <TabsList aria-label="Seções do torneio">
          {TABS.map((t) => (
            <TabsTrigger key={t.key} value={t.key}>
              {t.key === 'setup' && <Settings className="w-3.5 h-3.5" aria-hidden="true" />}
              {t.label}
            </TabsTrigger>
          ))}
        </TabsList>

        <TabsContent value="registrations">
          {reorderError && <p role="alert" className="mb-3 text-sm font-medium text-destructive">{reorderError}</p>}
          <RegistrationsTab tournamentId={tournament.id} tournamentStatus={tournament.status} categories={categories} friendly={tournament.kind === 'friendly'} slug={tournament.slug} onReorderCategories={reorderCategories} reorderingCategories={reordering} />
        </TabsContent>
        <TabsContent value="bracket">
          <BracketView tournamentId={tournament.id} categories={categories} pointsAwarded={tournament.pointsAwarded} friendly={tournament.kind === 'friendly'} />
        </TabsContent>
        <TabsContent value="schedule">
          <ScheduleView tournamentId={tournament.id} categories={categories} defaultStartDate={tournament.startDate} />
        </TabsContent>
        <TabsContent value="setup">
          <TournamentSetupTab
            tournament={tournament}
            categories={categories}
            onRefresh={fetchTournament}
          />
        </TabsContent>
      </Tabs>

      <FinalizeTournamentModal
        tournamentId={tournament.id}
        tournamentName={tournament.name}
        open={finalizeOpen}
        onClose={() => setFinalizeOpen(false)}
        onFinalized={fetchTournament}
      />
    </div>
  )
}
