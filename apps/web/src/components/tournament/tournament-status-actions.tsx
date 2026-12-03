'use client'

import { useState } from 'react'
import {
  TOURNAMENT_REVERTS,
  TOURNAMENT_STATUS_LABELS,
  TOURNAMENT_TRANSITIONS,
  dedicatedTransitionEndpoint,
  isTournamentRevert,
  type TournamentStatus,
} from '@birdie-atlas/validators'
import { Ban, DoorClosed, DoorOpen, Play, Undo2 } from 'lucide-react'
import { apiFetch } from '@/lib/api'
import { toast } from '@/hooks/use-toast'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'

const ACTIONS: Partial<Record<TournamentStatus, { label: string; icon: typeof Play; confirm?: string; destructive?: boolean }>> = {
  registration_open:   { label: 'Abrir inscrições', icon: DoorOpen },
  registration_closed: { label: 'Encerrar inscrições', icon: DoorClosed },
  in_progress:         { label: 'Iniciar torneio', icon: Play },
  cancelled: {
    label: 'Cancelar torneio',
    icon: Ban,
    destructive: true,
    confirm: 'Cancelar o torneio? Um torneio cancelado não pode voltar a nenhum outro status.',
  },
}

/**
 * Botões das transições simples permitidas a partir do status atual.
 * Encerrar e reabrir ficam com os fluxos próprios da página (pódio e reversão de pontos).
 */
export function TournamentStatusActions({
  tournamentId,
  status,
  onChanged,
}: {
  tournamentId: string
  status: TournamentStatus
  onChanged: () => void
}) {
  const [pending, setPending] = useState<TournamentStatus | null>(null)
  const [revertOpen, setRevertOpen] = useState(false)
  const [revertError, setRevertError] = useState<string | null>(null)
  const targets = TOURNAMENT_TRANSITIONS[status].filter((to) => !dedicatedTransitionEndpoint(status, to) && !isTournamentRevert(status, to))
  const previous = TOURNAMENT_REVERTS[status]

  async function transition(to: TournamentStatus) {
    const action = ACTIONS[to]
    if (action?.confirm && !confirm(action.confirm)) return
    setPending(to)
    try {
      await apiFetch(`/tournaments/${tournamentId}/transition`, { method: 'POST', json: { to } })
      onChanged()
    } catch (err) {
      toast({ variant: 'destructive', title: 'Não foi possível mudar o status', description: err instanceof Error ? err.message : String(err) })
    } finally {
      setPending(null)
    }
  }

  async function revert(to: TournamentStatus) {
    setPending(to)
    setRevertError(null)
    try {
      await apiFetch(`/tournaments/${tournamentId}/transition`, { method: 'POST', json: { to } })
      setRevertOpen(false)
      toast({ title: `Status voltou para ${TOURNAMENT_STATUS_LABELS[to]}` })
      onChanged()
    } catch (err) {
      setRevertError(err instanceof Error ? err.message : String(err))
    } finally {
      setPending(null)
    }
  }

  return (
    <>
      {targets.map((to) => {
        const action = ACTIONS[to]
        if (!action) return null
        const Icon = action.icon
        return (
          <button
            key={to}
            type="button"
            onClick={() => transition(to)}
            disabled={pending !== null}
            className={
              action.destructive
                ? 'inline-flex h-(--control-h) items-center gap-1.5 rounded-md bg-destructive/10 px-4 text-sm font-semibold text-destructive transition-colors hover:bg-destructive/15 disabled:opacity-50'
                : 'inline-flex h-(--control-h) items-center gap-1.5 rounded-md bg-primary px-4 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary-strong disabled:opacity-50'
            }
          >
            <Icon className="w-4 h-4" aria-hidden="true" />
            {pending === to ? 'Salvando...' : action.label}
          </button>
        )
      })}
      {previous && (
        <>
          <button
            type="button"
            onClick={() => { setRevertError(null); setRevertOpen(true) }}
            disabled={pending !== null}
            className="inline-flex h-(--control-h) items-center gap-1.5 rounded-md border border-border bg-card px-4 text-sm font-semibold text-foreground transition-colors hover:bg-muted disabled:opacity-50"
          >
            <Undo2 className="w-4 h-4" aria-hidden="true" />
            Voltar para {TOURNAMENT_STATUS_LABELS[previous]}
          </button>
          <Dialog open={revertOpen} onOpenChange={(next) => pending === null && setRevertOpen(next)}>
            <DialogContent className="sm:max-w-md">
              <DialogHeader>
                <DialogTitle>Voltar para {TOURNAMENT_STATUS_LABELS[previous]}?</DialogTitle>
                <DialogDescription>
                  O torneio sai de {TOURNAMENT_STATUS_LABELS[status]} e volta para {TOURNAMENT_STATUS_LABELS[previous]}. Inscrições e categorias não mudam.
                  {previous === 'draft' && ' Em rascunho o torneio some do portal público, e você pode seguir inscrevendo atletas.'}
                </DialogDescription>
              </DialogHeader>
              {revertError && <p role="alert" className="text-sm text-destructive">{revertError}</p>}
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setRevertOpen(false)} disabled={pending !== null}>
                  Manter status
                </Button>
                <Button type="button" onClick={() => revert(previous)} disabled={pending !== null}>
                  {pending === previous ? 'Voltando...' : `Voltar para ${TOURNAMENT_STATUS_LABELS[previous]}`}
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </>
      )}
    </>
  )
}
