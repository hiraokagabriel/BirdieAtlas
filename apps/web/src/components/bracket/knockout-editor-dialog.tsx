'use client'

import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { AlertTriangle, Loader2, Lock, LockOpen } from 'lucide-react'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { apiFetch } from '@/lib/api'
import type { BracketMatch } from '@/lib/bracket'
import {
  emptyPositions, layoutChanges, layoutOf, layoutOptions, sameGroupPositions, setSlot, slotIndex, slotKey,
  type LayoutSlot,
} from '@/lib/knockout-layout'

type Props = {
  drawId: string
  /** Partidas da primeira fase da eliminatória (com origem de vaga). */
  firstRound: readonly BracketMatch[]
  onClose: () => void
  onChanged: () => void
}

type LayoutResponse = { byePositions: number[]; sameGroupFirstRound: number }

/**
 * Edição manual da primeira fase: define onde fica cada colocado de grupo e cada BYE. Começa bloqueada (botão de
 * segurança); ao salvar, uma caixa de confirmação mostra cada mudança (antes riscado, depois o novo).
 */
export function KnockoutEditorDialog({ drawId, firstRound, onClose, onChanged }: Props) {
  const original = layoutOf(firstRound)
  const size = original.length
  const options = layoutOptions(original)
  const [unlocked, setUnlocked] = useState(false)
  const [slots, setSlots] = useState<LayoutSlot[]>(original)
  const [confirming, setConfirming] = useState(false)

  const changes = layoutChanges(original, slots)
  const empty = emptyPositions(slots)
  const sameGroup = sameGroupPositions(slots)
  const ordered = [...firstRound].sort((a, b) => a.position - b.position)

  const save = useMutation({
    mutationFn: () => apiFetch<LayoutResponse>(`/draws/${drawId}/knockout/layout`, { method: 'PUT', json: { slots } }),
    onSuccess: () => {
      onChanged()
      onClose()
    },
  })

  return (
    <>
      <Dialog open onOpenChange={(value) => !value && !save.isPending && !confirming && onClose()}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Editar chave manualmente</DialogTitle>
            <DialogDescription>
              Ajuste fino da primeira fase da eliminatória: onde fica cada colocado de grupo e onde ficam os BYE. Só é possível antes de a
              eliminatória ter vaga preenchida, horário ou quadra. Ao escolher uma vaga já usada em outro lado, os dois trocam de lugar.
            </DialogDescription>
          </DialogHeader>

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border p-3">
            <p className="text-sm">{unlocked ? 'Edição liberada.' : 'Edição bloqueada: libere para alterar a chave.'}</p>
            <Button
              type="button"
              variant={unlocked ? 'secondary' : 'outline'}
              size="sm"
              aria-pressed={unlocked}
              onClick={() => setUnlocked((value) => !value)}
              disabled={save.isPending}
            >
              {unlocked ? <LockOpen className="mr-2 size-4" aria-hidden="true" /> : <Lock className="mr-2 size-4" aria-hidden="true" />}
              {unlocked ? 'Bloquear edição' : 'Liberar edição'}
            </Button>
          </div>

          <div className="space-y-3">
            {ordered.map((match) => (
              <fieldset key={match.id} className="grid gap-3 rounded-lg border border-border p-3 sm:grid-cols-2" disabled={!unlocked || save.isPending}>
                <legend className="px-1 text-sm font-medium">Partida {match.position}</legend>
                {([1, 2] as const).map((side) => {
                  const index = slotIndex(match.position, side, size)
                  const id = `layout-${match.position}-${side}`
                  return (
                    <div key={side} className="space-y-1.5">
                      <Label htmlFor={id} className="text-xs font-normal">Lado {side}</Label>
                      <select
                        id={id}
                        className="h-(--control-h) w-full rounded-md border border-field-border bg-background px-3 text-sm disabled:opacity-60"
                        value={slotKey(slots[index] ?? null)}
                        onChange={(e) => {
                          save.reset()
                          setSlots(setSlot(slots, index, e.target.value))
                        }}
                      >
                        {options.map((option) => (
                          <option key={option.key} value={option.key}>{option.label}</option>
                        ))}
                      </select>
                    </div>
                  )
                })}
              </fieldset>
            ))}
          </div>

          {empty.length > 0 && (
            <p role="alert" className="text-sm text-destructive">
              A partida {empty.join(', ')} ficou sem nenhuma vaga (BYE contra BYE). Ajuste antes de salvar.
            </p>
          )}
          {sameGroup.length > 0 && (
            <p role="status" className="flex items-start gap-2 text-sm text-warning">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              Partida {sameGroup.join(', ')}: colegas do mesmo grupo se enfrentam na primeira fase.
            </p>
          )}
          {save.error && <p role="alert" className="text-sm text-destructive">{save.error.message}</p>}

          <DialogFooter>
            <Button variant="outline" onClick={onClose} disabled={save.isPending}>Cancelar</Button>
            <Button onClick={() => setConfirming(true)} disabled={!unlocked || changes.length === 0 || empty.length > 0 || save.isPending}>
              Revisar alterações{changes.length > 0 ? ` (${changes.length})` : ''}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {confirming && (
        <Dialog open onOpenChange={(value) => !value && !save.isPending && setConfirming(false)}>
          <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
            <DialogHeader>
              <DialogTitle>Tem certeza que deseja alterar a chave?</DialogTitle>
              <DialogDescription>Confira as mudanças abaixo. O que estiver riscado deixa de valer.</DialogDescription>
            </DialogHeader>
            <ul className="divide-y divide-border rounded-lg border border-border">
              {changes.map((change) => (
                <li key={`${change.position}-${change.side}`} className="flex flex-wrap items-center gap-x-2 gap-y-1 px-3 py-2 text-sm">
                  <span className="text-muted-foreground">Partida {change.position}, lado {change.side}:</span>
                  <del className="text-muted-foreground"><span className="sr-only">Antes: </span>{change.before}</del>
                  <span aria-hidden="true">→</span>
                  <ins className="font-semibold no-underline"><span className="sr-only">Depois: </span>{change.after}</ins>
                </li>
              ))}
            </ul>
            {save.error && <p role="alert" className="text-sm text-destructive">{save.error.message}</p>}
            <DialogFooter>
              <Button variant="outline" onClick={() => setConfirming(false)} disabled={save.isPending}>Voltar</Button>
              <Button onClick={() => save.mutate()} disabled={save.isPending}>
                {save.isPending ? <><Loader2 className="mr-2 size-4 animate-spin" aria-hidden="true" />Salvando...</> : 'Sim, alterar a chave'}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </>
  )
}
