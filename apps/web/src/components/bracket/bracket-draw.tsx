'use client'

import { useState } from 'react'
import { matchTitle, describeSlot, indexEntries, slotLabel, setsOf, type BracketEntry, type BracketMatch, type SetScore } from '@/lib/bracket'
import type { LiveMatch } from '@/lib/live'
import { BracketTree } from './bracket-tree'
import { RoundRobinDraw } from './round-robin-draw'
import { GroupKnockoutDraw } from './group-knockout-draw'
import { SwissDraw } from './swiss-draw'
import { DoubleEliminationDraw } from './double-elimination-draw'
import { MatchResultDialog } from './match-result-dialog'
import { DEFAULT_SCORING, scoringOfMatch, type RoundScoring, type ScoringRule } from '@birdie-atlas/validators'

type Category = { id: string; name: string; discipline: string }

type Props = {
  matches: BracketMatch[]
  registrations: BracketEntry[]
  results: SetScore[]
  activeCategory?: Category
  drawId: string
  /** Formato da categoria; sem ele, eliminação simples. */
  drawType?: string
  /** Grupos + eliminatória: quantos de cada grupo avançam (destaca a tabela). */
  advancePerGroup?: number
  /** Admin: chamado depois de gerar a eliminatória. */
  onKnockoutGenerated?: () => void
  /** Admin (suíço): chamado depois de gerar a próxima rodada. */
  onRoundGenerated?: () => void
  /** Público: sem diálogo de resultado, com links para o perfil dos atletas. */
  readonly?: boolean
  /** Placar ao vivo por id da partida (público). */
  live?: ReadonlyMap<string, LiveMatch>
  /** Pontuação da categoria (diálogo de resultado). */
  scoring?: ScoringRule
  /** Pontuação própria de fases da categoria (grupos ou rodada da chave). */
  roundScoring?: RoundScoring | null
  /** Impressão de uma categoria só: chave de 64 vagas espelhada. */
  mirrorPrint?: boolean
}

/** Chave de uma categoria. No admin abre o diálogo de resultado; no público é só leitura. */
export function BracketDraw({ matches, registrations, results, activeCategory, drawId, drawType, advancePerGroup, onKnockoutGenerated, onRoundGenerated, readonly = false, live, scoring, roundScoring, mirrorPrint = false }: Props) {
  const [selectedMatch, setSelectedMatch] = useState<BracketMatch | null>(null)

  const entries = indexEntries(registrations)
  const slotName = (regId: string | null) => slotLabel(describeSlot(regId, entries, false))

  return (
    <>
      {drawType === 'double_elimination' ? (
        <DoubleEliminationDraw
          matches={matches}
          entries={registrations}
          results={results}
          categoryName={activeCategory?.name}
          onSelectMatch={readonly ? undefined : setSelectedMatch}
          linkAthletes={readonly}
          live={live}
        />
      ) : drawType === 'swiss' ? (
        <SwissDraw
          drawId={drawId}
          matches={matches}
          entries={registrations}
          results={results}
          categoryName={activeCategory?.name}
          onSelectMatch={readonly ? undefined : setSelectedMatch}
          linkAthletes={readonly}
          live={live}
          onRoundGenerated={readonly ? undefined : onRoundGenerated}
        />
      ) : drawType === 'group_then_elimination' ? (
        <GroupKnockoutDraw
          drawId={drawId}
          matches={matches}
          entries={registrations}
          results={results}
          categoryName={activeCategory?.name}
          advancePerGroup={advancePerGroup}
          onSelectMatch={readonly ? undefined : setSelectedMatch}
          linkAthletes={readonly}
          live={live}
          onKnockoutGenerated={readonly ? undefined : onKnockoutGenerated}
        />
      ) : drawType === 'round_robin' ? (
        <RoundRobinDraw
          drawId={drawId}
          matches={matches}
          entries={registrations}
          results={results}
          categoryName={activeCategory?.name}
          onSelectMatch={readonly ? undefined : setSelectedMatch}
          linkAthletes={readonly}
          live={live}
        />
      ) : (
        <BracketTree
          matches={matches}
          entries={registrations}
          results={results}
          categoryName={activeCategory?.name}
          onSelectMatch={readonly ? undefined : setSelectedMatch}
          linkAthletes={readonly}
          live={live}
          mirrorPrint={mirrorPrint}
        />
      )}

      {!readonly && (
        <MatchResultDialog
          match={selectedMatch}
          open={!!selectedMatch}
          onClose={() => setSelectedMatch(null)}
          player1Name={slotName(selectedMatch?.registration1Id ?? null)}
          player2Name={slotName(selectedMatch?.registration2Id ?? null)}
          drawId={drawId}
          existingResults={selectedMatch ? setsOf(selectedMatch.id, results) : []}
          roundLabel={selectedMatch ? matchTitle(selectedMatch) : ''}
          scoring={scoringOfMatch(scoring ?? DEFAULT_SCORING, roundScoring, { stage: selectedMatch?.stage ?? null, round: selectedMatch?.round ?? 0 })}
        />
      )}
    </>
  )
}
