import { cn } from '@/lib/utils'
import {
  describeSlot,
  effectiveWinner,
  isByeMatch,
  setsOf,
  slotLabel,
  type BracketEntry,
  type BracketMatch,
  type BracketRound,
  type SetScore,
} from '@/lib/bracket'

/** Chave de 64 vagas (32 partidas na primeira fase): só ela usa o layout espelhado na impressão. */
export const MIRROR_PRINT_FIRST_ROUND_MATCHES = 32

type Props = {
  rounds: readonly BracketRound[]
  entries: ReadonlyMap<string, BracketEntry>
  results: readonly SetScore[]
}

/**
 * Chave espelhada para o papel (A4 paisagem): metade superior à esquerda, metade inferior à direita,
 * final no centro. Cada partida é um colchete que ocupa a metade central da célula, então a linha de
 * cima e a de baixo caem no meio das duas partidas que a alimentam, sem conectores extras.
 */
export function BracketMirrorPrint({ rounds, entries, results }: Props) {
  const maxRound = rounds[0]!.round
  const sides = rounds.slice(0, -1)
  const final = rounds[rounds.length - 1]!.matches[0]

  function names(match: BracketMatch) {
    const bye = isByeMatch(match, maxRound)
    const winner = effectiveWinner(match, setsOf(match.id, results), bye)
    const label = (regId: string | null) => slotLabel(describeSlot(regId, entries, bye))
    return { top: label(match.registration1Id), bottom: label(match.registration2Id), winner }
  }

  function column(round: BracketRound, side: 'left' | 'right') {
    const half = round.matches.length / 2
    const list = side === 'left' ? round.matches.slice(0, half) : round.matches.slice(half)
    return (
      <section key={`${side}-${round.round}`} aria-label={`${round.title}, ${side === 'left' ? 'lado esquerdo' : 'lado direito'}`} className="flex flex-col">
        <h3 className="h-[5mm] truncate text-center text-[6pt] uppercase tracking-wider text-muted-foreground">{round.title}</h3>
        <ol className="flex flex-1 flex-col">
          {list.map((match) => {
            const { top, bottom, winner } = names(match)
            return (
              <li key={match.id} className="flex flex-1 items-center">
                <div
                  className={cn(
                    'relative h-1/2 w-full border-y border-foreground/60',
                    side === 'left' ? 'border-r' : 'border-l text-right',
                  )}
                >
                  <span className={cn('absolute inset-x-[1mm] top-0 -translate-y-full truncate leading-tight', winner === 1 && 'font-semibold')}>{top}</span>
                  <span className={cn('absolute inset-x-[1mm] bottom-0 truncate leading-tight', winner === 2 && 'font-semibold')}>{bottom}</span>
                </div>
              </li>
            )
          })}
        </ol>
      </section>
    )
  }

  const finalNames = final ? names(final) : null
  return (
    <div
      aria-label="Chave espelhada para impressão"
      className="hidden h-[140mm] w-full grid-cols-[30mm_repeat(4,minmax(0,1fr))_38mm_repeat(4,minmax(0,1fr))_30mm] text-[6.5pt] print:grid"
    >
      {sides.map((round) => column(round, 'left'))}
      <section aria-label="Final" className="flex flex-col items-center justify-center gap-[2mm] px-[1mm] text-center">
        <h3 className="text-[7pt] font-semibold uppercase tracking-wider">Final</h3>
        {finalNames && (
          <>
            <p className={cn('w-full truncate border border-foreground/60 px-[1mm] py-[0.5mm]', finalNames.winner === 1 && 'font-semibold')}>{finalNames.top}</p>
            <p className="text-[6pt] text-muted-foreground">contra</p>
            <p className={cn('w-full truncate border border-foreground/60 px-[1mm] py-[0.5mm]', finalNames.winner === 2 && 'font-semibold')}>{finalNames.bottom}</p>
          </>
        )}
      </section>
      {[...sides].reverse().map((round) => column(round, 'right'))}
    </div>
  )
}
