'use client'

import { profilePath } from '@/lib/profile'
import { useProfileSlug } from '@/lib/use-profile-slug'
import { useState } from 'react'
import Link from 'next/link'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CheckCircle2, Loader2, Megaphone } from 'lucide-react'
import { apiFetch } from '@/lib/api'
import { freeCourtsFor, freeSinceLabel, suggestCourtNumber, type CourtsResponse } from '@/lib/courts'
import type { QueueMatch } from '@/lib/live'
import { Button } from '@/components/ui/button'
import { ChoiceGroup } from '@/components/ui/choice-group'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Skeleton } from '@/components/ui/skeleton'
import { EmptyNotice } from '@/components/public/notices'
import { rememberCourt } from './court-console'

type Props = {
  match: QueueMatch | null
  tournamentId: string
  onClose: () => void
  /** Chamado com a quadra quando a chamada dá certo. */
  onCalled?: (courtNumber: number) => void
}

/** "Chamar partida": mostra a partida e as quadras livres permitidas; a livre há mais tempo vem marcada. */
export function CallMatchDialog({ match, tournamentId, onClose, onCalled }: Props) {
  const perfil = useProfileSlug()
  const queryClient = useQueryClient()
  const [picked, setPicked] = useState<string | null>(null)
  const [called, setCalled] = useState<number | null>(null)

  const courtsQuery = useQuery({
    queryKey: ['courts', tournamentId],
    queryFn: () => apiFetch<CourtsResponse>(`/tournaments/${tournamentId}/courts`),
    enabled: match !== null,
  })
  const courts = courtsQuery.data?.courts ?? []
  const free = match ? freeCourtsFor(courts, match.categoryId) : []
  const suggested = suggestCourtNumber(free)
  const chosen = picked !== null && free.some((c) => String(c.courtNumber) === picked) ? picked : suggested !== null ? String(suggested) : null

  const call = useMutation({
    mutationFn: (vars: { matchId: string; courtNumber?: number }) =>
      apiFetch<{ matchId: string; courtNumber: number }>(`/draws/matches/${vars.matchId}/call`, {
        method: 'POST',
        json: vars.courtNumber !== undefined ? { courtNumber: vars.courtNumber } : {},
      }),
    onSuccess: (data) => {
      setCalled(data.courtNumber)
      rememberCourt(tournamentId, data.courtNumber)
      onCalled?.(data.courtNumber)
      void queryClient.invalidateQueries({ queryKey: ['courts', tournamentId] })
      void queryClient.invalidateQueries({ queryKey: ['live-queue', tournamentId] })
      void queryClient.invalidateQueries({ queryKey: ['live', tournamentId] })
    },
    // Outra mesa pode ter ocupado a quadra: atualiza a lista para escolher de novo.
    onError: () => void queryClient.invalidateQueries({ queryKey: ['courts', tournamentId] }),
  })

  function close() {
    if (call.isPending) return
    setPicked(null)
    setCalled(null)
    call.reset()
    onClose()
  }

  function confirm() {
    if (!match || chosen === null) return
    call.mutate({ matchId: match.matchId, ...(picked !== null ? { courtNumber: Number(chosen) } : {}) })
  }

  return (
    <Dialog open={match !== null} onOpenChange={(open) => !open && close()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><Megaphone className="size-4" aria-hidden="true" />Chamar partida</DialogTitle>
          <DialogDescription>{match ? `${match.categoryName} · ${match.roundLabel}` : ''}</DialogDescription>
        </DialogHeader>

        {match && (
          <p className="rounded-lg bg-muted/50 p-3 text-sm font-medium leading-snug">
            <span className="block break-words">{match.participant1}</span>
            <span className="block break-words text-muted-foreground">contra</span>
            <span className="block break-words">{match.participant2}</span>
          </p>
        )}

        {called !== null ? (
          <p role="status" className="flex items-center gap-2 rounded-lg border border-success/30 bg-success/10 px-3 py-2 text-sm text-success">
            <CheckCircle2 className="size-4 shrink-0" aria-hidden="true" />
            Partida chamada para a quadra {called}.
          </p>
        ) : courtsQuery.isPending ? (
          <div role="status" aria-busy="true"><span className="sr-only">Carregando quadras…</span><Skeleton className="h-12 w-full" /></div>
        ) : courtsQuery.isError ? (
          <p role="alert" className="text-sm font-medium text-destructive">Não foi possível carregar as quadras: {courtsQuery.error.message}</p>
        ) : free.length === 0 ? (
          <EmptyNotice>Nenhuma quadra livre para esta categoria. Chame de novo quando uma quadra liberar.</EmptyNotice>
        ) : (
          <ChoiceGroup
            legend="Quadra"
            options={free.map((c) => ({
              value: String(c.courtNumber),
              label: `Quadra ${c.courtNumber}`,
              content: (
                <span className="flex flex-col items-start leading-tight">
                  <span>Quadra {c.courtNumber}{c.courtNumber === suggested ? ' · sugerida' : ''}</span>
                  <span className="text-xs font-normal">{freeSinceLabel(c.freeSince) || 'ainda não usada'}</span>
                </span>
              ),
              labelFromContent: true,
            }))}
            value={chosen ?? ''}
            onChange={setPicked}
            disabled={call.isPending}
          />
        )}

        {call.isError && <p role="alert" className="text-sm font-medium text-destructive">{call.error.message}</p>}

        <DialogFooter>
          {called !== null ? (
            <>
              <Button type="button" variant="outline" onClick={close}>Fechar</Button>
              <Button asChild><Link href={profilePath(perfil, '/admin/live')}>Ir para o placar</Link></Button>
            </>
          ) : (
            <>
              <Button type="button" variant="outline" onClick={close} disabled={call.isPending}>Cancelar</Button>
              <Button type="button" onClick={confirm} disabled={call.isPending || chosen === null}>
                {call.isPending && <Loader2 className="animate-spin" aria-hidden="true" />}
                Chamar partida
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
