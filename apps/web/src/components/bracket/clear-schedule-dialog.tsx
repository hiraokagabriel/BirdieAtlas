'use client'

import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Loader2 } from 'lucide-react'
import { apiFetch } from '@/lib/api'

type Props = {
  tournamentId: string
  matchIds: string[]
  open: boolean
  onClose: () => void
  /** Chamado depois de gravar, para limpar a seleção. */
  onDone: () => void
}

export function ClearScheduleDialog({ tournamentId, matchIds, open, onClose, onDone }: Props) {
  const queryClient = useQueryClient()
  const { mutate, isPending, error } = useMutation({
    mutationFn: () => apiFetch<{ cleared: number; skipped: number }>(`/tournaments/${tournamentId}/schedule/clear`, { method: 'POST', json: { matchIds } }),
    onSuccess: () => {
      // A agenda lê 'schedule-all'; cada chaveamento lê ['matches', drawId].
      queryClient.invalidateQueries({ queryKey: ['schedule-all'] })
      queryClient.invalidateQueries({ queryKey: ['matches'] })
      onDone()
      onClose()
    },
  })
  const n = matchIds.length

  return (
    <Dialog open={open} onOpenChange={(v) => !v && !isPending && onClose()}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Remover horários</DialogTitle>
          <DialogDescription>
            {n === 1 ? 'O horário e a quadra de 1 partida serão apagados.' : `O horário e a quadra de ${n} partidas serão apagados.`}
            {' '}Partidas ao vivo ou encerradas não mudam. Você pode gerar a agenda de novo depois.
          </DialogDescription>
        </DialogHeader>

        {error && (
          <p role="alert" className="text-xs font-medium text-destructive">
            Não foi possível remover os horários: {error.message}
          </p>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={isPending}>Cancelar</Button>
          <Button variant="destructive" onClick={() => mutate()} disabled={isPending}>
            {isPending ? <><Loader2 className="w-4 h-4 mr-2 animate-spin" aria-hidden="true" />Removendo...</> : `Remover ${n === 1 ? '1 horário' : `${n} horários`}`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
