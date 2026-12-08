'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Loader2 } from 'lucide-react'
import { apiFetch } from '@/lib/api'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import type { AthleteRow } from './athletes-view'

type Usage = { registrations: { tournament: string; category: string; status: string }[]; rankingEntries: number; blocker: string | null }

/** Exclusão com checagem: mostra onde o atleta está inscrito e só deixa excluir quando está livre (senão, desativar). */
export function DeleteAthleteDialog({ athlete, onClose, onDeleted }: { athlete: AthleteRow; onClose: () => void; onDeleted: () => void }) {
  const queryClient = useQueryClient()
  const usage = useQuery({ queryKey: ['athletes', 'usage', athlete.id], queryFn: () => apiFetch<Usage>(`/athletes/${athlete.id}/usage`) })
  const remove = useMutation({
    mutationFn: () => apiFetch(`/athletes/${athlete.id}`, { method: 'DELETE' }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['athletes'] })
      onDeleted()
    },
  })
  const blocked = usage.data?.blocker ?? null

  return (
    <Dialog open onOpenChange={(open) => !open && !remove.isPending && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Excluir {athlete.name}?</DialogTitle>
          <DialogDescription>O atleta sai das listas e da busca pública. Dá para restaurar depois, na aba Lixeira.</DialogDescription>
        </DialogHeader>
        {usage.isLoading ? (
          <p role="status" className="text-sm text-muted-foreground">Verificando inscrições...</p>
        ) : usage.isError ? (
          <p role="alert" className="text-sm text-destructive">Não foi possível verificar o uso do atleta: {usage.error.message}</p>
        ) : blocked ? (
          <p role="alert" className="text-sm text-destructive">{blocked}</p>
        ) : (
          <p role="status" className="text-sm text-muted-foreground">Sem inscrições nem ranking: pode excluir.</p>
        )}
        {remove.isError && <p role="alert" className="text-sm text-destructive">{remove.error.message}</p>}
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={remove.isPending}>Cancelar</Button>
          <Button variant="destructive" onClick={() => remove.mutate()} disabled={usage.isLoading || usage.isError || !!blocked || remove.isPending}>
            {remove.isPending ? <><Loader2 className="mr-2 size-4 animate-spin" aria-hidden="true" />Excluindo...</> : 'Excluir'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
