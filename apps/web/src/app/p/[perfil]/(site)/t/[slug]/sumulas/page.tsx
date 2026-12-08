import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { cache } from 'react'
import { ApiError, apiFetch } from '@/lib/api'
import { formatTvTime, tvUpcoming, type QueueMatch } from '@/lib/live'
import { EmptyNotice, ErrorNotice } from '@/components/public/notices'
import { PrintButton } from '@/components/shared/print-button'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  BLANK_PHASES, blankSheets, filterByRange, hasRange, isInvertedRange, isOpenMatch, orderForPrint, parseBlankRequest, parseIncludeOpen, parseRange, sheetRoundTitle,
} from '@/lib/scoresheet-range'

// Súmulas para imprimir: uma por partida pronta para começar (os dois lados definidos), por horário.
// Para quadras sem operador com celular: a mesa anota o placar no papel e lança depois no diálogo de resultado.
export const dynamic = 'force-dynamic'

type PageProps = {
  params: Promise<{ perfil: string; slug: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

const loadTournament = cache(async (perfil: string, slug: string): Promise<{ id: string; name: string } | 'error'> => {
  try {
    return await apiFetch<{ id: string; name: string }>(`/tournaments/by-slug/${encodeURIComponent(slug)}`, { tenant: perfil })
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) notFound()
    return 'error'
  }
})

export async function generateMetadata({ params }: Pick<PageProps, 'params'>): Promise<Metadata> {
  const { perfil, slug } = await params
  const tournament = await loadTournament(perfil, slug)
  return { title: tournament === 'error' ? 'Súmulas · BirdieAtlas' : `Súmulas · ${tournament.name} · BirdieAtlas` }
}

const SETS = [1, 2, 3] as const
// Renderizada no servidor: o horário sai no fuso da federação, não no do processo.
const TIME_ZONE = 'America/Sao_Paulo'

function Scoresheet({ match, tournamentName }: { match: QueueMatch; tournamentName: string }) {
  const where = [match.courtNumber != null ? `Quadra ${match.courtNumber}` : 'Quadra ____', formatTvTime(match.scheduledAt, new Date(), TIME_ZONE) || 'Horário ____'].join(' · ')
  return (
    <article aria-label={`Súmula: ${match.participant1 || 'a definir'} x ${match.participant2 || 'a definir'}`} className="space-y-3">
      <header className="flex flex-wrap items-baseline justify-between gap-2 border-b border-border pb-2">
        <div>
          <p className="text-xs text-muted-foreground">{tournamentName}</p>
          <h2 className="text-base font-semibold">{match.categoryName} · {sheetRoundTitle(match)}</h2>
        </div>
        <p className="text-sm font-medium">{where}</p>
      </header>
      <table className="w-full border-collapse text-sm">
        <caption className="sr-only">Placar por set de {match.participant1 || 'lado em branco'} contra {match.participant2 || 'lado em branco'}</caption>
        <thead>
          <tr>
            <th scope="col" className="w-1/2 border border-border px-2 py-1 text-left font-medium">Lado</th>
            {SETS.map((n) => (
              <th key={n} scope="col" className="border border-border px-2 py-1 font-medium">Set {n}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {[match.participant1, match.participant2].map((name, i) => (
            <tr key={i}>
              <th scope="row" className="border border-border px-2 py-3 text-left font-semibold">
                {name || <><span className="sr-only">Lado {i + 1} em branco</span><span aria-hidden="true" className="inline-block h-5 w-full border-b border-foreground" /></>}
              </th>
              {SETS.map((n) => (
                <td key={n} className="h-12 border border-border" />
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <div className="grid gap-x-6 gap-y-3 pt-2 text-sm sm:grid-cols-3">
        <p>Vencedor: <span className="inline-block w-32 border-b border-foreground" /></p>
        <p>Árbitro: <span className="inline-block w-32 border-b border-foreground" /></p>
        <p>Mesa: <span className="inline-block w-32 border-b border-foreground" /></p>
      </div>
    </article>
  )
}

export default async function ScoresheetsPage({ params, searchParams }: PageProps) {
  const { perfil, slug } = await params
  const search = await searchParams
  const range = parseRange(search)
  const includeOpen = parseIncludeOpen(search)
  const blankRequest = parseBlankRequest(search)
  const tournament = await loadTournament(perfil, slug)
  if (tournament === 'error') {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-bold tracking-tight">Súmulas</h1>
        <ErrorNotice>Não foi possível carregar o torneio. Tente de novo em instantes.</ErrorNotice>
      </div>
    )
  }

  let queue: QueueMatch[] | null = null
  try {
    queue = orderForPrint(tvUpcoming(await apiFetch<QueueMatch[]>(`/tournaments/${tournament.id}/live/queue${includeOpen ? '?include=pending' : ''}`, { tenant: perfil }), Number.POSITIVE_INFINITY))
  } catch (err) {
    // Torneio apagado entre as duas chamadas: mesma resposta do slug inexistente.
    if (err instanceof ApiError && err.status === 404) notFound()
    queue = null
  }

  let categoryNames: string[] = []
  try {
    categoryNames = (await apiFetch<{ name: string }[]>(`/tournaments/${tournament.id}/categories`, { tenant: perfil })).map((c) => c.name)
  } catch {
    // Sem a lista, o gerador em branco só some; o resto da página segue.
  }
  const blank = blankRequest ? blankSheets(tournament.id, blankRequest) : null

  const all = queue
  const inverted = isInvertedRange(range)
  queue = queue && !inverted ? filterByRange(queue, range, TIME_ZONE) : inverted ? [] : queue
  const filtered = hasRange(range)
  const openCount = queue?.filter(isOpenMatch).length ?? 0

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Súmulas · {tournament.name}</h1>
          <p className="text-sm text-muted-foreground">Uma por partida pronta para começar, por horário. A mesa anota e depois lança o resultado.</p>
        </div>
        {((blank && blank.length > 0) || (queue && queue.length > 0)) && <PrintButton />}
      </div>
      {all && (
        <form method="get" className="flex flex-wrap items-end gap-3 rounded-xl border border-border p-3 print:hidden">
          <div className="space-y-1">
            <label htmlFor="sumulas-dia" className="block text-xs font-medium">Dia</label>
            <Input id="sumulas-dia" name="dia" type="date" defaultValue={range.day} className="w-40" />
          </div>
          <div className="space-y-1">
            <label htmlFor="sumulas-de" className="block text-xs font-medium">Das</label>
            <Input id="sumulas-de" name="de" type="time" defaultValue={range.from} className="w-32" />
          </div>
          <div className="space-y-1">
            <label htmlFor="sumulas-ate" className="block text-xs font-medium">Até (exclusive)</label>
            <Input id="sumulas-ate" name="ate" type="time" defaultValue={range.to} className="w-32" />
          </div>
          <label className="flex items-center gap-2 pb-2 text-sm">
            <input type="checkbox" name="abertos" value="1" defaultChecked={includeOpen} className="size-6" />
            Mostrar jogos não consolidados
          </label>
          <Button type="submit">Filtrar</Button>
          {(filtered || includeOpen) && <Button asChild variant="outline"><a href="?">Limpar</a></Button>}
          <p role="status" className="basis-full text-xs text-muted-foreground">
            {inverted
              ? 'O horário inicial vem depois do final. Ajuste o intervalo.'
              : filtered || includeOpen
                ? `Mostrando ${queue?.length ?? 0} de ${all?.length ?? 0} súmulas${includeOpen ? `, ${openCount} com lado em branco para preencher à caneta (jogos que ainda aguardam definição, como as próximas fases)` : ''}.${filtered ? ' Partidas sem horário ficam de fora do intervalo.' : ''} A impressão sai só com as mostradas.`
                : 'Opcional: escolha o dia e o intervalo (por exemplo, das 10:00 às 11:00) e marque "Mostrar jogos não consolidados" para imprimir também as próximas fases, em branco.'}
          </p>
        </form>
      )}
      {categoryNames.length > 0 && (
        <form method="get" className="flex flex-wrap items-end gap-3 rounded-xl border border-border p-3 print:hidden">
          <h2 className="basis-full text-sm font-semibold">Súmulas em branco</h2>
          <p className="basis-full text-xs text-muted-foreground">
            Gera súmulas numeradas (por exemplo, Oitavas de final 1 a 8) sem nomes, horário nem quadra, para preencher à caneta. Não depende de sorteio.
          </p>
          <div className="space-y-1">
            <label htmlFor="sumulas-branco" className="block text-xs font-medium">Categoria</label>
            <select id="sumulas-branco" name="branco" defaultValue={blankRequest?.category ?? ''} required className="h-(--control-h) rounded-md border border-field-border bg-background px-2.5 text-sm">
              <option value="" disabled>Escolha</option>
              {categoryNames.map((name) => <option key={name} value={name}>{name}</option>)}
            </select>
          </div>
          <div className="space-y-1">
            <label htmlFor="sumulas-fase" className="block text-xs font-medium">Fase</label>
            <select id="sumulas-fase" name="fase" defaultValue={blankRequest?.phase ?? 'oitavas'} className="h-(--control-h) rounded-md border border-field-border bg-background px-2.5 text-sm">
              {BLANK_PHASES.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
            </select>
          </div>
          <div className="space-y-1">
            <label htmlFor="sumulas-qtd" className="block text-xs font-medium">Quantidade</label>
            <Input id="sumulas-qtd" name="qtd" type="number" min={1} max={64} defaultValue={blankRequest?.count} placeholder="padrão da fase" className="w-36" />
          </div>
          <Button type="submit">Gerar em branco</Button>
          {blank && <Button asChild variant="outline"><a href="?">Voltar às súmulas</a></Button>}
        </form>
      )}
      {blank ? (
        <ol className="space-y-6">
          {blank.map((match) => (
            <li key={match.matchId} className="print-avoid-break rounded-xl border border-border bg-card p-4 print:rounded-none print:border-x-0 print:border-t-0 print:p-0 print:pb-6">
              <Scoresheet match={match} tournamentName={tournament.name} />
            </li>
          ))}
        </ol>
      ) : queue === null ? (
        <ErrorNotice>Não foi possível carregar as partidas. Tente de novo em instantes.</ErrorNotice>
      ) : queue.length === 0 ? (
        <EmptyNotice>
          {filtered ? 'Nenhuma súmula neste intervalo. Ajuste o dia ou os horários.' : 'Nenhuma partida pronta para começar (as duas vagas definidas) neste torneio.'}
        </EmptyNotice>
      ) : (
        <ol className="space-y-6">
          {queue.map((match) => (
            <li key={match.matchId} className="print-avoid-break rounded-xl border border-border bg-card p-4 print:rounded-none print:border-x-0 print:border-t-0 print:p-0 print:pb-6">
              <Scoresheet match={match} tournamentName={tournament.name} />
            </li>
          ))}
        </ol>
      )}
    </div>
  )
}
