'use client'

import { useQuery } from '@tanstack/react-query'
import { apiFetch } from '@/lib/api'
import { buildResultsTimeline, type TimelineBracket, type TimelineResult } from '@/lib/results-timeline'
import { formatTvTime } from '@/lib/live'
import { cn } from '@/lib/utils'
import { EmptyNotice, ErrorNotice } from '@/components/public/notices'
import { ROWS } from '@/components/public/rows'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'

// Mesmo fuso das súmulas: o navegador do visitante pode estar em outro.
const TIME_ZONE = 'America/Sao_Paulo'

function Side({ name, won, lost }: { name: string; won: boolean; lost: boolean }) {
  return (
    <p className={cn('truncate', won ? 'font-bold' : lost ? 'text-muted-foreground' : 'font-medium')}>
      {name}
      {won && <span className="sr-only"> (vencedor)</span>}
    </p>
  )
}

function ResultRow({ result }: { result: TimelineResult }) {
  return (
    <li className="flex min-h-14 items-center gap-3 px-4 py-2">
      <time dateTime={result.finishedAt} className="w-14 shrink-0 font-heading text-lg font-semibold tabular-nums">
        {formatTvTime(result.finishedAt, new Date(), TIME_ZONE)}
      </time>
      <div className="min-w-0 flex-1">
        <p className="truncate text-xs text-muted-foreground">
          {result.categoryName} · {result.phase}
        </p>
        <Side name={result.side1} won={result.winner === 1} lost={result.winner === 2} />
        <Side name={result.side2} won={result.winner === 2} lost={result.winner === 1} />
      </div>
      <p className="shrink-0 text-right font-heading text-base font-semibold tabular-nums">
        {result.kind === 'walkover' ? 'W.O.' : result.score}
        {result.kind === 'retired' && <span className="block text-xs font-normal text-muted-foreground">Desistência</span>}
      </p>
    </li>
  )
}

/** Resultados já encerrados do torneio, na ordem em que foram gravados (mais antigo primeiro). */
export function ResultsTimeline({ tournamentId }: { tournamentId: string }) {
  const { data, isPending, isError, error, refetch } = useQuery({
    queryKey: ['public-results', tournamentId],
    queryFn: () => apiFetch<TimelineBracket[]>(`/tournaments/${tournamentId}/brackets`),
    refetchInterval: 30_000,
  })
  const results = data ? buildResultsTimeline(data) : []

  return (
    <section aria-labelledby="resultados-ordem" className="space-y-3">
      <h3 id="resultados-ordem" className="font-heading text-xl font-semibold">Resultados na ordem em que aconteceram</h3>
      {isPending ? (
        <div className="space-y-2" role="status" aria-label="Carregando resultados">
          <Skeleton className="h-14 w-full" /><Skeleton className="h-14 w-full" /><Skeleton className="h-14 w-full" />
        </div>
      ) : isError ? (
        <div className="space-y-3">
          <ErrorNotice>Não foi possível carregar os resultados: {error.message}</ErrorNotice>
          <Button variant="outline" onClick={() => void refetch()}>Tentar de novo</Button>
        </div>
      ) : results.length === 0 ? (
        <EmptyNotice>Nenhuma partida encerrada ainda. Os resultados aparecem aqui assim que forem lançados.</EmptyNotice>
      ) : (
        <ol className={ROWS}>
          {results.map((r) => <ResultRow key={r.matchId} result={r} />)}
        </ol>
      )}
    </section>
  )
}
