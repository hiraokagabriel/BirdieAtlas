'use client'

import { useState, useEffect } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Loader2, X } from 'lucide-react'
import { CalendarClock } from '@/components/icons/ba'
import { apiFetch } from '@/lib/api'

/** Instante (ISO) no formato do campo datetime-local, na hora local do navegador. */
function toLocalInput(iso: string): string {
  const d = new Date(iso)
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16)
}

type Match = {
  id: string
  round: number
  roundLabel?: string | null
  scheduledAt: string | null
  courtNumber: number | null
}

type Props = {
  match: Match | null
  open: boolean
  onClose: () => void
  player1Name: string
  player2Name: string
  drawId: string
}

export function ScheduleDialog({ match, open, onClose, player1Name, player2Name, drawId }: Props) {
  const queryClient = useQueryClient()
  const [scheduledAt, setScheduledAt] = useState('')
  const [courtNumber, setCourtNumber] = useState('')

  useEffect(() => {
    if (open && match) {
      setScheduledAt(match.scheduledAt ? toLocalInput(match.scheduledAt) : '')
      setCourtNumber(match.courtNumber ? String(match.courtNumber) : '')
    }
  }, [open, match])

  const { mutate, isPending, error } = useMutation({
    mutationFn: (body: { scheduledAt: string | null; courtNumber: number | null }) =>
      apiFetch(`/draws/matches/${match!.id}/schedule`, { method: 'PATCH', json: body }),
    onSuccess: () => {
      // A aba Agenda lê 'schedule-all'; o chaveamento lê 'matches'.
      queryClient.invalidateQueries({ queryKey: ['schedule-all'] })
      queryClient.invalidateQueries({ queryKey: ['matches', drawId] })
      onClose()
    },
  })
  const save = () => mutate({
    // O campo é hora local; a API guarda o instante (ISO com Z).
    scheduledAt: scheduledAt ? new Date(scheduledAt).toISOString() : null,
    courtNumber: courtNumber ? parseInt(courtNumber, 10) : null,
  })

  const roundLabel = match?.roundLabel ? match.roundLabel
    : match?.round === 1 ? 'Final'
    : match?.round === 2 ? 'Semifinal'
    : match?.round === 3 ? 'Quartas de Final'
    : `Fase ${match?.round}`

  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <CalendarClock className="w-4 h-4" aria-hidden="true" />
            Agendar Partida
          </DialogTitle>
          <DialogDescription>{roundLabel}: {player1Name} contra {player2Name}.</DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="scheduled-at">Data e hora</Label>
            <Input
              id="scheduled-at"
              type="datetime-local"
              value={scheduledAt}
              onChange={(e) => setScheduledAt(e.target.value)}
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="court">Quadra</Label>
            <Input
              id="court"
              type="number"
              min={1}
              placeholder="Ex: 1"
              value={courtNumber}
              onChange={(e) => setCourtNumber(e.target.value)}
            />
          </div>
        </div>

        {match?.scheduledAt && (
          <button
            onClick={() => mutate({ scheduledAt: null, courtNumber: null })}
            disabled={isPending}
            type="button"
            className="flex min-h-6 items-center gap-1.5 text-xs text-destructive underline-offset-2 hover:underline"
          >
            <X className="w-3 h-3" aria-hidden="true" /> Remover agendamento
          </button>
        )}

        {error && (
          <p role="alert" className="text-xs font-medium text-destructive">
            Não foi possível salvar o agendamento: {error.message}
          </p>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={isPending}>Cancelar</Button>
          <Button onClick={save} disabled={isPending}>
            {isPending ? <><Loader2 className="w-4 h-4 mr-2 animate-spin" aria-hidden="true" />Salvando...</> : 'Confirmar'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
