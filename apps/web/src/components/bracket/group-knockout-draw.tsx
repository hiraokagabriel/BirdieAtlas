'use client'

import { useMemo, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { Swords } from '@/components/icons/ba'
import { ErrorNotice, EmptyNotice } from '@/components/public/notices'
import { ApiError, apiFetch } from '@/lib/api'
import { describeSlot, indexEntries, slotLabel, type BracketEntry, type BracketMatch, type SetScore } from '@/lib/bracket'
import type { LiveMatch } from '@/lib/live'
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

  if (matches.length === 0) return <EmptyNotice>Nenhuma partida nesta chave.</EmptyNotice>

  const groupMatches = matches.filter((m) => m.stage === 'group')
  const knockoutMatches = matches.filter((m) => m.stage === 'knockout' || m.stage === 'third_place')
  const groupKeys = [...new Set(groupMatches.map((m) => m.groupKey ?? ''))].filter(Boolean).sort()
  const canGenerate = !!onKnockoutGenerated && knockoutMatches.length === 0
  // W.O. só muda antes de a eliminatória começar (a API recusa depois): sem inscritos, horário ou quadra.
  const treeMatches = knockoutMatches.filter((m) => m.stage === 'knockout')
  const firstRoundNo = Math.max(0, ...treeMatches.map((m) => m.round))
  const firstRound = treeMatches.filter((m) => m.round === firstRoundNo)
  const canEdit = !!onKnockoutGenerated && firstRound.length > 1 &&
    treeMatches.every((m) => !m.registration1Id && !m.registration2Id && !m.scheduledAt && m.courtNumber == null && m.status !== 'completed' && m.status !== 'in_progress' && m.status !== 'retired')
  const canChangeByes = canEdit && firstRound.some((m) => m.status === 'walkover')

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
        {canEdit && (
          <div className="flex flex-wrap gap-2">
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
