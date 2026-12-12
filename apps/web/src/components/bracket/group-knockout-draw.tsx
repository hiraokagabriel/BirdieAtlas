'use client'

import { useMemo, useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { Loader2 } from 'lucide-react'
import { Swords } from '@/components/icons/ba'
import { ErrorNotice, EmptyNotice } from '@/components/public/notices'
import { ApiError, apiFetch } from '@/lib/api'
import { describeSlot, indexEntries, slotLabel, type BracketEntry, type BracketMatch, type SetScore } from '@/lib/bracket'
import type { LiveMatch } from '@/lib/live'
import { emptyPositions, layoutChanges, layoutOf, layoutOptions, sameGroupPositions, setSlot, type LayoutSlot } from '@/lib/knockout-layout'
import { Button } from '@/components/ui/button'
import { BracketTree } from './bracket-tree'
import { KnockoutByesDialog } from './knockout-byes-dialog'
import { KnockoutEditorDialog } from './knockout-editor-dialog'
import { MatchRounds } from './match-rounds'
import { StandingsTable } from './standings-table'
import { useStandings } from './use-standings'

export type GroupKnockoutDrawProps = {
  drawId: string
  matches: readonly BracketMatch[]
  entries: readonly BracketEntry[]
  results: readonly SetScore[]
  categoryName?: string | undefined
  /** Quantos de cada grupo avançam (destaca as primeiras posições). */
  advancePerGroup?: number | undefined
  onSelectMatch?: ((match: BracketMatch) => void) | undefined
  linkAthletes?: boolean | undefined
  live?: ReadonlyMap<string, LiveMatch> | undefined
  /** Admin: mostra o botão "Gerar eliminatória" e avisa quando ela foi criada. */
  onKnockoutGenerated?: (() => void) | undefined
}

/** Grupos + eliminatória: um bloco por grupo (classificação e rodadas) e, depois, a chave eliminatória. */
export function GroupKnockoutDraw({
  drawId, matches, entries, results, categoryName, advancePerGroup, onSelectMatch, linkAthletes, live, onKnockoutGenerated,
}: GroupKnockoutDrawProps) {
  const { data, error } = useStandings(drawId, matches, results)
  const entryIndex = useMemo(() => indexEntries(entries), [entries])
  const nameOf = (regId: string) => slotLabel(describeSlot(regId, entryIndex, false))
  const [generating, setGenerating] = useState(false)
  const [generateError, setGenerateError] = useState<string | null>(null)
  const [byesOpen, setByesOpen] = useState(false)
  const [editorOpen, setEditorOpen] = useState(false)
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState<LayoutSlot[]>([])
  const saveLayout = useMutation({
    mutationFn: () => apiFetch(`/draws/${drawId}/knockout/layout`, { method: 'PUT', json: { slots: draft } }),
    onSuccess: () => { setEditing(false); onKnockoutGenerated?.() },
  })

  if (matches.length === 0) return <EmptyNotice>Nenhuma partida nesta chave.</EmptyNotice>

  const groupMatches = matches.filter((m) => m.stage === 'group')
  const knockoutMatches = matches.filter((m) => m.stage === 'knockout' || m.stage === 'third_place')
  const groupKeys = [...new Set(groupMatches.map((m) => m.groupKey ?? ''))].filter(Boolean).sort()
  const canGenerate = !!onKnockoutGenerated && knockoutMatches.length === 0
  // A chave só muda antes de a eliminatória começar (a API recusa depois): nenhuma partida dela em andamento ou com resultado.
  // Vaga já preenchida pelos grupos, horário e quadra podem existir (a edição refaz as vagas).
  const treeMatches = knockoutMatches.filter((m) => m.stage === 'knockout')
  const firstRoundNo = Math.max(0, ...treeMatches.map((m) => m.round))
  const firstRound = treeMatches.filter((m) => m.round === firstRoundNo)
  const canEdit = !!onKnockoutGenerated && firstRound.length > 1 &&
    treeMatches.every((m) => m.status !== 'completed' && m.status !== 'in_progress' && m.status !== 'retired' && !(m.status === 'walkover' && m.registration1Id && m.registration2Id))
  const canChangeByes = canEdit && firstRound.some((m) => m.status === 'walkover')

  const original = layoutOf(firstRound)
  const draftChanges = layoutChanges(original, draft)
  const draftEmpty = emptyPositions(draft)
  const draftSameGroup = sameGroupPositions(draft)
  const hasFilledSlots = firstRound.some((m) => m.registration1Id || m.registration2Id)

  function startEditing() {
    const ok = window.confirm(
      'Quer seguir e editar as vagas da eliminatória?\n\nAs mudanças só valem depois de salvar. ' +
      (hasFilledSlots ? 'Os classificados que já entraram na chave serão colocados de novo nas vagas escolhidas.' : 'As vagas ainda estão vazias: só a origem de cada uma muda.'),
    )
    if (!ok) return
    saveLayout.reset()
    setDraft(original)
    setEditing(true)
  }

  function requestSave() {
    const ok = window.confirm(
      `Salvar as alterações na chave?\n\n${draftChanges.length} ${draftChanges.length === 1 ? 'vaga muda' : 'vagas mudam'} de lugar. ` +
      (hasFilledSlots ? 'Os classificados já colocados serão refeitos conforme a nova ordem.' : ''),
    )
    if (ok) saveLayout.mutate()
  }

  async function generateKnockout() {
    setGenerating(true)
    setGenerateError(null)
    try {
      await apiFetch(`/draws/${drawId}/knockout`, { method: 'POST' })
      onKnockoutGenerated?.()
    } catch (err) {
      setGenerateError(err instanceof ApiError || err instanceof Error ? err.message : 'Erro ao gerar a eliminatória.')
    } finally {
      setGenerating(false)
    }
  }

  return (
    <div className="space-y-10 p-4">
      {groupKeys.map((key) => {
        const standings = data?.groups.find((g) => g.key === key)
        return (
          <section key={key} className="space-y-4">
            <h3 className="text-lg font-semibold">Grupo {key}</h3>
            {error && data ? (
              <ErrorNotice>Não foi possível atualizar a classificação: {error}. Os números abaixo podem estar desatualizados.</ErrorNotice>
            ) : null}
            {error && !data ? (
              <ErrorNotice>Não foi possível carregar a classificação: {error}</ErrorNotice>
            ) : !standings ? (
              <p role="status" className="text-sm text-muted-foreground">Carregando classificação...</p>
            ) : (
              <StandingsTable
                rows={standings.rows}
                nameOf={nameOf}
                label={`Classificação do Grupo ${key}${categoryName ? ` de ${categoryName}` : ''}`}
                highlightTop={advancePerGroup ?? 0}
              />
            )}
            <MatchRounds
              matches={groupMatches.filter((m) => m.groupKey === key)}
              entries={entries}
              results={results}
              onSelectMatch={onSelectMatch}
              linkAthletes={linkAthletes}
              live={live}
              stripPrefix={`Grupo ${key} · `}
            />
          </section>
        )
      })}

      <section className="space-y-4">
        <h3 className="text-lg font-semibold">Eliminatória</h3>
        {canEdit && editing && (
          <div className="space-y-2 rounded-lg border border-primary/40 p-3">
            <p className="text-sm">Edição das vagas liberada: escolha, em cada partida da primeira fase, de onde vem cada lado. Escolher uma vaga já usada troca os dois lados.</p>
            {draftEmpty.length > 0 && <p role="alert" className="text-sm text-destructive">A partida {draftEmpty.join(', ')} ficou sem nenhuma vaga (BYE contra BYE). Ajuste antes de salvar.</p>}
            {draftSameGroup.length > 0 && <p role="status" className="text-sm text-warning">Partida {draftSameGroup.join(', ')}: colegas do mesmo grupo se enfrentam na primeira fase.</p>}
            {saveLayout.error && <p role="alert" className="text-sm text-destructive">{saveLayout.error.message}</p>}
            <div className="flex flex-wrap gap-2">
              <Button size="sm" onClick={requestSave} disabled={draftChanges.length === 0 || draftEmpty.length > 0 || saveLayout.isPending}>
                {saveLayout.isPending ? 'Salvando...' : `Salvar alterações${draftChanges.length > 0 ? ` (${draftChanges.length})` : ''}`}
              </Button>
              <Button size="sm" variant="outline" onClick={() => setEditing(false)} disabled={saveLayout.isPending}>Cancelar edição</Button>
            </div>
          </div>
        )}
        {canEdit && !editing && (
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={startEditing}>Editar vagas na chave</Button>
            {canChangeByes && <Button variant="outline" size="sm" onClick={() => setByesOpen(true)}>Alterar W.O.</Button>}
            <Button variant="outline" size="sm" onClick={() => setEditorOpen(true)}>Editar chave manualmente</Button>
            {editorOpen && (
              <KnockoutEditorDialog
                drawId={drawId}
                firstRound={firstRound}
                onClose={() => setEditorOpen(false)}
                onChanged={() => onKnockoutGenerated?.()}
              />
            )}
            {byesOpen && (
              <KnockoutByesDialog
                drawId={drawId}
                firstRound={firstRound}
                open
                onClose={() => setByesOpen(false)}
                onChanged={() => onKnockoutGenerated?.()}
              />
            )}
          </div>
        )}
        {knockoutMatches.length > 0 ? (
          <BracketTree
            matches={knockoutMatches}
            entries={entries}
            results={results}
            categoryName={categoryName}
            onSelectMatch={onSelectMatch}
            linkAthletes={linkAthletes}
            live={live}
            {...(editing && canEdit ? {
              slotEditor: {
                firstRound: firstRoundNo,
                slots: draft,
                options: layoutOptions(original),
                disabled: saveLayout.isPending,
                onChange: (index: number, key: string) => { saveLayout.reset(); setDraft((current) => setSlot(current, index, key)) },
              },
            } : {})}
          />
        ) : canGenerate ? (
          <div className="space-y-3 rounded-xl border border-dashed border-border p-6">
            <p className="text-sm text-muted-foreground">
              Esta chave foi sorteada antes de a eliminatória nascer com o sorteio. Gere as vagas agora: os grupos e os
              resultados ficam como estão e cada vaga é preenchida quando o grupo termina.
            </p>
            {generateError && (
              <p role="alert" className="text-sm text-destructive">{generateError}</p>
            )}
            <button
              type="button"
              onClick={generateKnockout}
              disabled={generating}
              className="inline-flex items-center gap-2 rounded-lg bg-primary px-5 py-2 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90 disabled:opacity-50"
            >
              {generating ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <Swords className="size-4" aria-hidden="true" />}
              {generating ? 'Gerando...' : 'Gerar eliminatória'}
            </button>
          </div>
        ) : (
          <EmptyNotice>A eliminatória será definida quando os grupos terminarem.</EmptyNotice>
        )}
      </section>
    </div>
  )
}
