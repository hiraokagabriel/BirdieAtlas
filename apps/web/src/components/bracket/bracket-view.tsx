'use client'

import { CategoryPicker } from '@/components/shared/category-picker'
import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { apiFetch } from '@/lib/api'
import { BracketDraw } from './bracket-draw'
import type { CategoryDrawConfig, RoundScoring } from '@birdie-atlas/validators'
import { DoubleEliminationConfigFields, EMPTY_GROUP_CONFIG, GroupConfigFields, SwissConfigFields, groupConfigBody, swissConfigBody, type GroupConfigForm } from './group-config-fields'
import { ErrorNotice } from '@/components/public/notices'
import { BracketSkeleton } from './bracket-tree'
import type { BracketMatch, BracketEntry, SetScore } from '@/lib/bracket'
import { Eye, EyeOff, Loader2, AlertTriangle, CheckCircle2, RotateCcw, X, Lock, Trash2 } from 'lucide-react'
import { Trophy, Shuffle, Star } from '@/components/icons/ba'
import { ChoiceGroup } from '@/components/ui/choice-group'
import { adminAuthHeaders } from '@/lib/admin-token'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001'

type Category    = {
  id: string; name: string; discipline: string; drawType?: string
  pointsPerSet?: number; setPointCap?: number; setsToWin?: number; drawConfig?: CategoryDrawConfig | null; roundScoring?: RoundScoring | null
}
type Match       = BracketMatch
type Registration = BracketEntry
type Draw        = { id: string; published: boolean; config?: { groupCount?: number; advancePerGroup?: number; rounds?: number } | null }
type MatchResult = SetScore
type DrawMode    = 'random' | 'seeded'

// ─── Draw Mode ───────────────────────────────────────────────────────────────

const DRAW_MODE_CLASS = 'flex-1 flex-col gap-3 p-5 rounded-xl border-2 min-h-0 h-auto'

/** Escolha do modo de sorteio: dois cartões que são botões de rádio (nome = título + descrição). */
function DrawModeGroup({ legend, value, onChange }: { legend: string; value: DrawMode; onChange: (m: DrawMode) => void }) {
  const card = (mode: DrawMode, selected: boolean) => {
    const isRandom = mode === 'random'
    return {
      value: mode,
      label: isRandom ? 'Sorteio Aleatório' : 'Com Cabeças de Chave',
      labelFromContent: true,
      className: 'border-border bg-background hover:border-primary/40 hover:bg-muted/50',
      activeClassName: 'border-primary bg-primary/5 text-foreground',
      content: (
        <>
          <span aria-hidden="true" className={`flex size-10 items-center justify-center rounded-full ${
            selected ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground'
          }`}>
            {isRandom ? <Shuffle className="size-5" /> : <Star className="size-5" />}
          </span>
          <span className="block text-center">
            <span className="block text-sm font-semibold">{isRandom ? 'Sorteio Aleatório' : 'Com Cabeças de Chave'}</span>
            <span className="mt-1 block text-xs font-normal text-muted-foreground">
              {isRandom
                ? 'Todos os atletas embaralhados de forma totalmente aleatória'
                : 'Cabeças de chave fixadas; demais atletas sorteados aleatoriamente'}
            </span>
          </span>
        </>
      ),
    }
  }
  return (
    <ChoiceGroup
      legend={legend}
      hideLegend
      options={[card('seeded', value === 'seeded'), card('random', value === 'random')]}
      value={value}
      onChange={onChange}
      className="w-full"
      optionClassName={DRAW_MODE_CLASS}
    />
  )
}

// ─── BracketView ─────────────────────────────────────────────────────────────

/** Sorteio: separa inscritos do mesmo clube (melhor esforço, só quem não é cabeça de chave). Ligado por padrão. */
function SeparateClubsToggle({ checked, onChange }: { checked: boolean; onChange: (value: boolean) => void }) {
  return (
    <label className="flex w-full cursor-pointer items-start gap-3 rounded-lg border border-border p-3 text-sm">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="mt-0.5 size-4 accent-primary" />
      <span>
        <span className="block font-medium">Separar atletas do mesmo clube</span>
        <span className="block text-xs text-muted-foreground">Evita confrontos entre o mesmo clube nas primeiras rodadas e nos grupos, quando possível. Cabeças de chave não mudam de lugar.</span>
      </span>
    </label>
  )
}

export function BracketView({
  tournamentId,
  categories,
  pointsAwarded = false,
  friendly = false,
}: {
  tournamentId: string
  categories: Category[]
  pointsAwarded?: boolean
  /** Torneio amistoso: não pontua, então não oferece distribuir pontos. */
  friendly?: boolean
}) {
  const [selectedCategoryId, setActiveCategoryId] = useState<string>('')
  // As categorias chegam depois da primeira renderização: sem escolha explícita, usa a primeira
  const activeCategoryId = selectedCategoryId || categories[0]?.id || ''
  const activeCategory = categories.find((c) => c.id === activeCategoryId)
  const queryClient    = useQueryClient()
  const [alreadyAwarded, setAlreadyAwarded] = useState(pointsAwarded)
  const [selectedMode,   setSelectedMode]   = useState<DrawMode>('seeded')
  const [generateError,  setGenerateError]  = useState<string | null>(null)
  const [showRedraw,     setShowRedraw]      = useState(false)
  const [redrawMode,     setRedrawMode]      = useState<DrawMode>('seeded')
  const [redrawError,    setRedrawError]     = useState<string | null>(null)
  const [showDelete,     setShowDelete]      = useState(false)
  const [groupConfig,    setGroupConfig]     = useState<GroupConfigForm>(EMPTY_GROUP_CONFIG)
  const [swissRounds,    setSwissRounds]     = useState('')
  const [separateClubs, setSeparateClubs]   = useState(true)
  // null = padrão da categoria (o servidor completa o que o sorteio não informa).
  const [deResetChoice,  setDeReset]         = useState<boolean | null>(null)

  const categoryDefaults = activeCategory?.drawConfig ?? undefined
  const deReset = deResetChoice ?? categoryDefaults?.doubleEliminationReset ?? true
  const scoring = activeCategory?.pointsPerSet && activeCategory.setPointCap && activeCategory.setsToWin
    ? { pointsPerSet: activeCategory.pointsPerSet, setPointCap: activeCategory.setPointCap, setsToWin: activeCategory.setsToWin }
    : undefined

  const { data: draws, isLoading: loadingDraw, error: drawsError } = useQuery({
    queryKey: ['draws', activeCategoryId],
    queryFn:  () => apiFetch<Draw[]>(`/tournaments/categories/${activeCategoryId}/draws`),
    enabled:  !!activeCategoryId,
  })

  const draw = draws?.[0]

  const { data: matches, isLoading: loadingMatches, error: matchesError } = useQuery({
    queryKey: ['matches', draw?.id],
    queryFn:  () => apiFetch<Match[]>(`/draws/${draw!.id}/matches`),
    enabled:  !!draw?.id,
  })

  const { data: registrations, error: registrationsError } = useQuery({
    queryKey: ['registrations', activeCategoryId],
    queryFn:  () => apiFetch<Registration[]>(`/tournaments/categories/${activeCategoryId}/registrations`),
    enabled:  !!activeCategoryId,
  })

  const { data: allResults, error: resultsError } = useQuery({
    queryKey: ['results', draw?.id],
    queryFn:  async () => {
      if (!matches) return []
      const results = await Promise.all(matches.map((m) => apiFetch<MatchResult[]>(`/draws/matches/${m.id}/result`)))
      return results.flat()
    },
    enabled: !!matches?.length,
  })

  const { data: allDrawsData } = useQuery({
    queryKey: ['all-draws-status', tournamentId],
    queryFn:  async () => {
      const results: { categoryId: string; allDone: boolean }[] = []
      for (const cat of categories) {
        const drawList = await apiFetch<Draw[]>(`/tournaments/categories/${cat.id}/draws`)
        if (!drawList.length) { results.push({ categoryId: cat.id, allDone: false }); continue }
        const matchList = await apiFetch<Match[]>(`/draws/${drawList[0].id}/matches`)
        const knockoutPending = cat.drawType === 'group_then_elimination' && !matchList.some((m) => m.stage === 'knockout')
        const swissRoundsTotal = drawList[0].config?.rounds ?? 0
        const swissPending = cat.drawType === 'swiss' && new Set(matchList.map((m) => m.round)).size < swissRoundsTotal
        // O reset da grande final fica vazio quando não é preciso: não conta como pendência.
        const grandFinalPending = cat.drawType === 'double_elimination' && !matchList.some((m) => m.stage === 'grand_final' && ['completed', 'walkover', 'retired'].includes(m.status))
        const done = matchList.length > 0 && !knockoutPending && !swissPending && !grandFinalPending &&
          matchList.every((m) => ['completed', 'walkover', 'retired'].includes(m.status) || (m.stage === 'grand_final_reset' && m.registration1Id === null))
        results.push({ categoryId: cat.id, allDone: done })
      }
      return results
    },
    enabled: categories.length > 0,
  })

  const allTournamentDone = allDrawsData?.every((d) => d.allDone) ?? false

  function invalidateAll() {
    queryClient.invalidateQueries({ queryKey: ['draws', activeCategoryId] })
    queryClient.invalidateQueries({ queryKey: ['matches'] })
    queryClient.invalidateQueries({ queryKey: ['results'] })
    queryClient.invalidateQueries({ queryKey: ['all-draws-status', tournamentId] })
  }

  const { mutate: togglePublish, isPending: isTogglingPublish } = useMutation({
    mutationFn: async () => {
      const action = draw?.published ? 'unpublish' : 'publish'
      const res = await fetch(`${API_URL}/draws/${draw!.id}/${action}`, { method: 'POST', headers: adminAuthHeaders() })
      if (!res.ok) throw new Error('Erro ao alterar publicação')
      return res.json()
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['draws', activeCategoryId] }),
  })

  const [awardError, setAwardError] = useState<string | null>(null)
  const { mutate: awardPoints, isPending: isAwarding, data: awardResult } = useMutation({
    mutationFn: () =>
      apiFetch<{ awarded: { athleteId: string; placement: number; points: number }[] }>(
        `/tournaments/${tournamentId}/award-points`, { method: 'POST' },
      ),
    onMutate: () => setAwardError(null),
    onSuccess: () => setAlreadyAwarded(true),
    // A mensagem da API diz o que falta (ex.: nenhum ranking tem regra para o nível do torneio)
    onError: (err: Error) => setAwardError(err.message),
  })
  const { mutate: generateDraw, isPending: isGenerating } = useMutation({
    mutationFn: async () => {
      setGenerateError(null)
      const res = await fetch(`${API_URL}/draws/generate/${activeCategoryId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...adminAuthHeaders() },
        body: JSON.stringify({ mode: selectedMode, separateClubs, ...(activeCategory?.drawType === 'group_then_elimination' ? groupConfigBody(groupConfig) : {}), ...(activeCategory?.drawType === 'swiss' ? swissConfigBody(swissRounds) : {}), ...(activeCategory?.drawType === 'double_elimination' && deResetChoice !== null ? { doubleEliminationReset: deResetChoice } : {}) }),
      })
      if (!res.ok) { const e = await res.json(); throw new Error(e.error ?? 'Erro ao gerar chaveamento') }
      return res.json()
    },
    onSuccess:  invalidateAll,
    onError: (err: Error) => setGenerateError(err.message),
  })

  const { mutate: redraw, isPending: isRedrawing } = useMutation({
    mutationFn: async () => {
      setRedrawError(null)
      const res = await fetch(`${API_URL}/draws/${draw!.id}/redraw`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...adminAuthHeaders() },
        body: JSON.stringify({ mode: redrawMode, separateClubs, ...(activeCategory?.drawType === 'group_then_elimination' ? groupConfigBody(groupConfig) : {}), ...(activeCategory?.drawType === 'swiss' ? swissConfigBody(swissRounds) : {}), ...(activeCategory?.drawType === 'double_elimination' && deResetChoice !== null ? { doubleEliminationReset: deResetChoice } : {}) }),
      })
      if (!res.ok) { const e = await res.json(); throw new Error(e.error ?? 'Erro ao ressortear') }
      return res.json()
    },
    onSuccess: () => { setShowRedraw(false); invalidateAll() },
    onError: (err: Error) => setRedrawError(err.message),
  })

  const { mutate: deleteDraw, isPending: isDeleting, error: deleteError, reset: resetDelete } = useMutation({
    mutationFn: () => apiFetch(`/draws/${draw!.id}`, { method: 'DELETE' }),
    onSuccess: () => { setShowDelete(false); setShowRedraw(false); invalidateAll() },
  })

  const isLoading = loadingDraw || loadingMatches
  const loadError = drawsError ?? matchesError ?? registrationsError ?? resultsError

  return (
    <div className="space-y-4">

      {/* Category selector */}
      <CategoryPicker
        categories={categories}
        value={activeCategoryId}
        onChange={(id) => { setActiveCategoryId(id); setGenerateError(null); setShowRedraw(false) }}
        optionClassName="px-4"
      />

      {/* Publish banner + Ressortear button */}
      {draw && (
        <div className={`flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 rounded-lg border ${
          draw.published ? 'bg-success/10 border-success/30 text-success' : 'bg-warning/10 border-warning/30 text-warning'
        }`}>
          <div className="flex items-center gap-2">
            <div aria-hidden="true" className={`w-2 h-2 rounded-full ${draw.published ? 'bg-success' : 'bg-warning'}`} />
            <span className="text-sm font-medium">
              {draw.published ? 'Chaveamento publicado — visível na página pública' : 'Rascunho — não visível na página pública'}
            </span>
          </div>
          <div className="flex items-center gap-2">
            {/* Ressortear — bloqueado quando publicado */}
            {draw.published ? (
              <button
                type="button"
                disabled
                title="Despublique a chave antes de ressortear"
                className="flex items-center gap-1.5 text-sm font-medium px-3 py-1 rounded-md text-success cursor-not-allowed disabled:opacity-60"
              >
                <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                Ressortear
                <span className="sr-only"> (indisponível: despublique a chave antes)</span>
              </button>
            ) : (
              <button
                onClick={() => { setShowRedraw((v) => !v); setRedrawError(null) }}
                className="flex items-center gap-1.5 text-sm font-medium px-3 py-1 rounded-md transition-colors hover:bg-warning/10 text-warning"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Ressortear
              </button>
            )}
            {!draw.published && (
              <button
                type="button"
                onClick={() => { resetDelete(); setShowDelete(true) }}
                className="flex items-center gap-1.5 text-sm font-medium px-3 py-1 rounded-md transition-colors hover:bg-warning/10 text-warning"
              >
                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                Apagar chave
              </button>
            )}
            {/* Publicar / Despublicar */}
            <button
              onClick={() => togglePublish()}
              disabled={isTogglingPublish}
              className={`flex items-center gap-1.5 text-sm font-medium px-3 py-1 rounded-md transition-colors ${
                draw.published
                  ? 'hover:bg-success/10 text-success'
                  : 'hover:bg-warning/10 text-warning'
              }`}
            >
              {isTogglingPublish
                ? <Loader2 className="w-3.5 h-3.5 animate-spin" />
                : draw.published
                  ? <><EyeOff className="w-3.5 h-3.5" /> Despublicar</>
                  : <><Eye className="w-3.5 h-3.5" /> Publicar</>}
            </button>
          </div>
        </div>
      )}

      <Dialog open={showDelete} onOpenChange={(open) => { if (!isDeleting) setShowDelete(open) }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Apagar chave</DialogTitle>
            <DialogDescription>
              A chave desta categoria, com todas as partidas e resultados, será apagada. As inscrições continuam. Depois, gere a chave de novo.
            </DialogDescription>
          </DialogHeader>
          {deleteError && (
            <p role="alert" className="flex items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
              <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
              {deleteError.message}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setShowDelete(false)} disabled={isDeleting}>Cancelar</Button>
            <Button type="button" variant="destructive" onClick={() => deleteDraw()} disabled={isDeleting}>
              {isDeleting ? <><Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Apagando...</> : <><Trash2 className="h-4 w-4" aria-hidden="true" /> Apagar chave</>}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Redraw confirmation panel — only shown when not published */}
      {showRedraw && draw && !draw.published && (
        <div className="rounded-xl border-2 border-warning/30 bg-warning/10 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <p className="font-semibold text-foreground">Ressortear chaveamento</p>
              <p className="text-xs text-warning mt-0.5">
                Todos os resultados desta categoria serão <strong>apagados</strong> e a chave será gerada novamente.
              </p>
            </div>
            <button type="button" aria-label="Fechar ressorteio" onClick={() => setShowRedraw(false)} className="rounded p-2 text-warning hover:bg-warning/15">
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>

          <DrawModeGroup legend="Modo do novo sorteio" value={redrawMode} onChange={setRedrawMode} />
          {activeCategory?.drawType !== 'round_robin' && activeCategory?.drawType !== 'double_elimination' && (
            <SeparateClubsToggle checked={separateClubs} onChange={setSeparateClubs} />
          )}
          {activeCategory?.drawType === 'group_then_elimination' && (
            <GroupConfigFields value={groupConfig} onChange={setGroupConfig} defaults={categoryDefaults} />
          )}
          {activeCategory?.drawType === 'swiss' && <SwissConfigFields value={swissRounds} onChange={setSwissRounds} defaultRounds={categoryDefaults?.swissRounds} />}
          {activeCategory?.drawType === 'double_elimination' && <DoubleEliminationConfigFields reset={deReset} onChange={setDeReset} />}

          {redrawError && (
            <div role="alert" className="flex items-center gap-2 px-4 py-3 rounded-lg border border-destructive/30 bg-destructive/10 text-destructive text-sm">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              {redrawError}
            </div>
          )}

          <div className="flex items-center justify-end gap-3">
            <button
              onClick={() => setShowRedraw(false)}
              className="px-4 py-2 rounded-lg border border-border text-sm font-medium hover:bg-muted transition-colors"
            >
              Cancelar
            </button>
            <button
              onClick={() => redraw()}
              disabled={isRedrawing}
              className="inline-flex h-(--control-h) items-center gap-2 rounded-md bg-primary px-4 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary-strong disabled:opacity-50"
            >
              {isRedrawing
                ? <><Loader2 className="w-4 h-4 animate-spin" /> Ressorteando...</>
                : <><RotateCcw className="w-4 h-4" /> Confirmar ressorteio</>}
            </button>
          </div>
        </div>
      )}

      {/* Award points banner */}
      {allTournamentDone && friendly && (
        <div className="flex items-center gap-2 rounded-lg border border-border bg-muted/40 px-4 py-3 text-sm text-muted-foreground">
          <Trophy className="h-4 w-4" aria-hidden="true" />
          Todas as partidas encerradas. Torneio amistoso: não pontua em rankings. Para distribuir pontos, torne-o oficial em Configurações.
        </div>
      )}

      {allTournamentDone && !friendly && (
        <div className={`flex flex-wrap items-center justify-between gap-2 px-4 py-3 rounded-lg border ${
          alreadyAwarded || awardResult ? 'bg-success/10 border-success/30' : 'bg-info/10 border-info/30'
        }`}>
          <div className="flex items-center gap-2">
            {alreadyAwarded || awardResult
              ? <CheckCircle2 className="w-4 h-4 text-success" />
              : <Trophy className="w-4 h-4 text-info" />}
            <div>
              <p className={`text-sm font-medium ${alreadyAwarded || awardResult ? 'text-success' : 'text-info'}`}>
                {alreadyAwarded
                  ? 'Pontos já distribuídos'
                  : awardResult
                    ? `Pontos distribuídos — ${awardResult.awarded.length} atletas premiados`
                    : 'Todas as partidas encerradas'}
              </p>
              {!alreadyAwarded && !awardResult && (
                <p className="text-xs text-info mt-0.5">
                  Pronto para distribuir os pontos nos rankings
                </p>
              )}
            </div>
          </div>
          {!alreadyAwarded && !awardResult && (
            <button
              onClick={() => awardPoints()}
              disabled={isAwarding}
              className="flex items-center gap-1.5 text-sm font-medium px-3 py-1.5 rounded-md bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
            >
              {isAwarding
                ? <><Loader2 className="w-3.5 h-3.5 animate-spin" /> Distribuindo...</>
                : <><Trophy className="w-3.5 h-3.5" /> Distribuir pontos</>}
            </button>
          )}
        </div>
      )}

      {awardError && (
        <div role="alert" className="flex items-center gap-2 px-4 py-2.5 rounded-lg border border-warning/30 bg-warning/10 text-warning text-sm">
          <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
          {awardError}
        </div>
      )}

      {/* Bracket area */}
      <div className="min-w-0">
        {loadError ? (
          <ErrorNotice>Não foi possível carregar a chave: {loadError.message}</ErrorNotice>
        ) : isLoading ? (
          <div className="rounded-xl border border-border bg-card"><BracketSkeleton /></div>
        ) : !draw ? (
          <div className="rounded-xl border border-border bg-card">
          <div className="p-10 flex flex-col items-center gap-6 max-w-lg mx-auto">
            <div className="text-center">
              <p className="text-lg font-semibold">Chave ainda não sorteada</p>
              <p className="text-sm text-muted-foreground mt-1">
                Escolha o modo de sorteio para a categoria <span className="font-medium">{activeCategory?.name}</span>
              </p>
            </div>
            <DrawModeGroup legend="Modo de sorteio" value={selectedMode} onChange={setSelectedMode} />
            {activeCategory?.drawType !== 'round_robin' && activeCategory?.drawType !== 'double_elimination' && (
            <SeparateClubsToggle checked={separateClubs} onChange={setSeparateClubs} />
            )}
            {activeCategory?.drawType === 'group_then_elimination' && (
              <GroupConfigFields value={groupConfig} onChange={setGroupConfig} defaults={categoryDefaults} />
            )}
            {activeCategory?.drawType === 'swiss' && <SwissConfigFields value={swissRounds} onChange={setSwissRounds} defaultRounds={categoryDefaults?.swissRounds} />}
            {activeCategory?.drawType === 'double_elimination' && <DoubleEliminationConfigFields reset={deReset} onChange={setDeReset} />}
            {generateError && (
              <div role="alert" className="flex items-center gap-2 w-full px-4 py-3 rounded-lg border border-destructive/30 bg-destructive/10 text-destructive text-sm">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                {generateError}
              </div>
            )}
            <button
              onClick={() => generateDraw()}
              disabled={isGenerating}
              className="inline-flex items-center gap-2 px-6 py-2.5 rounded-lg bg-primary text-primary-foreground text-sm font-semibold hover:bg-primary/90 disabled:opacity-50 transition-colors"
            >
              {isGenerating
                ? <><Loader2 className="w-4 h-4 animate-spin" /> Gerando...</>
                : <><Shuffle className="w-4 h-4" /> Sortear chave</>}
            </button>
          </div>
          </div>
        ) : (
          <BracketDraw
            matches={matches ?? []}
            registrations={registrations ?? []}
            results={allResults ?? []}
            activeCategory={activeCategory}
            drawId={draw.id}
            drawType={activeCategory?.drawType}
            {...(scoring ? { scoring } : {})}
            roundScoring={activeCategory?.roundScoring ?? null}
            {...(draw.config?.advancePerGroup ? { advancePerGroup: draw.config.advancePerGroup } : {})}
            onKnockoutGenerated={invalidateAll}
            onRoundGenerated={invalidateAll}
          />
        )}
      </div>
    </div>
  )
}
