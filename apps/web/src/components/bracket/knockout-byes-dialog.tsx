'use client'

import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { Loader2 } from 'lucide-react'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { apiFetch } from '@/lib/api'
import { sourceLabel, type BracketMatch } from '@/lib/bracket'

type Props = {
  drawId: string
  /** Partidas da primeira fase da eliminatória (com origem de vaga), em qualquer ordem. */
  firstRound: readonly BracketMatch[]
  open: boolean
  onClose: () => void
  onChanged: () => void
}

type ByesResponse = { byePositions: number[]; sameGroupFirstRound: number }

function describe(match: BracketMatch): string {
  const sides = [match.slot1Source, match.slot2Source].filter((s) => !!s).map((s) => sourceLabel(s!))
  return sides.length === 1 ? `${sides[0]} x BYE` : sides.join(' x ')
}

/** Escolhe quais partidas da primeira fase ficam com W.O. (a mesma quantidade de hoje). */
export function KnockoutByesDialog({ drawId, firstRound, open, onClose, onChanged }: Props) {
  const ordered = [...firstRound].sort((a, b) => a.position - b.position)
  const current = ordered.filter((m) => m.status === 'walkover').map((m) => m.position)
  const [selected, setSelected] = useState<number[]>(current)
  const [warning, setWarning] = useState<string | null>(null)

  const save = useMutation({
    mutationFn: () => apiFetch<ByesResponse>(`/draws/${drawId}/knockout/byes`, { method: 'PUT', json: { byePositions: selected } }),
    onSuccess: (data) => {
      if (data.sameGroupFirstRound > 0) {
        setWarning(`Atenção: ${data.sameGroupFirstRound} partida(s) da primeira fase ficaram com atletas do mesmo grupo.`)
      } else {
        onClose()
      }
      onChanged()
    },
  })

  const changed = selected.length === current.length && selected.some((p) => !current.includes(p))

  return (
    <Dialog open={open} onOpenChange={(value) => !value && !save.isPending && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Alterar W.O. da eliminatória</DialogTitle>
          <DialogDescription>
            Marque as partidas da primeira fase que ficam com W.O. ({current.length} {current.length === 1 ? 'marcada' : 'marcadas'}).
            A melhor vaga de cada partida marcada avança direto; a outra vai para a partida que deixa de ter W.O.
          </DialogDescription>
        </DialogHeader>

        <fieldset className="space-y-2" disabled={save.isPending}>
          <legend className="mb-1 text-sm font-medium">Partidas com W.O.</legend>
          {ordered.map((match) => (
            <div key={match.id} className="flex items-center gap-2">
              <input
                id={`bye-${match.id}`}
                type="checkbox"
                className="size-4 rounded accent-primary"
                checked={selected.includes(match.position)}
                onChange={(e) => {
                  setWarning(null)
                  save.reset()
                  setSelected(e.target.checked ? [...selected, match.position] : selected.filter((p) => p !== match.position))
                }}
              />
              <Label htmlFor={`bye-${match.id}`} className="font-normal">
                Partida {match.position}: {describe(match)}
              </Label>
            </div>
          ))}
        </fieldset>

        {selected.length !== current.length && (
          <p role="status" className="text-sm text-muted-foreground">Marque exatamente {current.length}.</p>
        )}
        {save.error && <p role="alert" className="text-sm text-destructive">{save.error.message}</p>}
        {warning && <p role="status" className="text-sm text-warning">{warning}</p>}

        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={save.isPending}>{warning ? 'Fechar' : 'Cancelar'}</Button>
          {!warning && (
            <Button onClick={() => save.mutate()} disabled={save.isPending || !changed}>
              {save.isPending ? <><Loader2 className="mr-2 size-4 animate-spin" aria-hidden="true" />Salvando...</> : 'Salvar'}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
