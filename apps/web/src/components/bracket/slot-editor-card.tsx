'use client'

import { Label } from '@/components/ui/label'
import { slotIndex, slotKey, type LayoutSlot } from '@/lib/knockout-layout'
import type { BracketMatch } from '@/lib/bracket'

/** Edição das vagas da primeira fase direto na chave: o que o admin escolhe vale como rascunho até salvar. */
export type SlotEditor = {
  /** Número da rodada da primeira fase (a de maior número). */
  firstRound: number
  slots: readonly LayoutSlot[]
  options: readonly { key: string; label: string }[]
  /** Posições da primeira fase que não mudam (já começaram): ficam como cartão normal, fora da edição. */
  locked?: ReadonlySet<number>
  disabled?: boolean
  onChange: (index: number, key: string) => void
}

/** Cartão da primeira fase em modo de edição: um select por lado, escolher uma vaga já usada troca os dois lados. */
export function SlotEditorCard({ match, editor }: { match: BracketMatch; editor: SlotEditor }) {
  const size = editor.slots.length
  return (
    <fieldset className="grid gap-2 rounded-lg border border-primary/50 bg-card p-3" disabled={editor.disabled}>
      <legend className="px-1 text-xs font-medium text-muted-foreground">Partida {match.position}</legend>
      {([1, 2] as const).map((side) => {
        const index = slotIndex(match.position, side, size)
        const id = `inline-slot-${match.id}-${side}`
        return (
          <div key={side} className="space-y-1">
            <Label htmlFor={id} className="text-xs font-normal">Partida {match.position}, lado {side}</Label>
            <select
              id={id}
              className="h-(--control-h) w-full rounded-md border border-field-border bg-background px-2 text-sm disabled:opacity-60"
              value={slotKey(editor.slots[index] ?? null)}
              onChange={(e) => editor.onChange(index, e.target.value)}
            >
              {editor.options.map((option) => <option key={option.key} value={option.key}>{option.label}</option>)}
            </select>
          </div>
        )
      })}
    </fieldset>
  )
}
