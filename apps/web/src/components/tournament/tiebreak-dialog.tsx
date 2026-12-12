'use client'

import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { DEFAULT_TIEBREAK, TIEBREAK_LABELS, TIEBREAK_RULES, type CategoryDrawConfig, type TiebreakRule } from '@birdie-atlas/validators'
import { apiFetch } from '@/lib/api'
import { Button } from '@/components/ui/button'
import { ChoiceGroup } from '@/components/ui/choice-group'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Field, FIELD_CONTROL_CLASS } from '@/components/ui/field'

interface CategoryRef { id: string; name: string; drawType?: string; drawConfig?: CategoryDrawConfig | null }

interface ApplyResult {
  tiebreak: TiebreakRule
  categories: { categoryId: string; name: string; status: 'applied' | 'unchanged' | 'blocked'; reseeded: number; reason?: string }[]
}

const WHOLE = 'all'
export const usesTiebreak = (c: CategoryRef) => c.drawType === 'round_robin' || c.drawType === 'group_then_elimination'

/** Troca o critério de desempate de uma categoria ou do campeonato todo; a eliminatória ainda não jogada é ressorteada. */
export function TiebreakDialog({ open, onClose, tournamentId, categories, onApplied }: {
  open: boolean; onClose: () => void; tournamentId: string; categories: CategoryRef[]; onApplied: () => void
}) {
  const eligible = categories.filter(usesTiebreak)
  const queryClient = useQueryClient()
  const [scope, setScope] = useState<string>(WHOLE)
  const [rule, setRule] = useState<TiebreakRule>(DEFAULT_TIEBREAK)

  const apply = useMutation({
    mutationFn: () => apiFetch<ApplyResult>(
      scope === WHOLE ? `/tournaments/${tournamentId}/tiebreak` : `/tournaments/categories/${scope}/tiebreak`,
      { method: 'PUT', json: { tiebreak: rule } },
    ),
    onSuccess: () => { void queryClient.invalidateQueries(); onApplied() },
  })
  function close() { apply.reset(); onClose() }
  const result = apply.data

  return (
    <Dialog open={open} onOpenChange={(next) => !next && close()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Critério de desempate</DialogTitle>
          <DialogDescription>
            Vale para todos contra todos e para a fase de grupos. Antes do critério abaixo, empatados nas vitórias se decidem pelo confronto direto.
          </DialogDescription>
        </DialogHeader>

        {result ? (
          <div className="space-y-2" role="status">
            <p className="text-sm font-medium">Critério “{TIEBREAK_LABELS[result.tiebreak].label}” aplicado.</p>
            <ul className="space-y-1 text-sm">
              {result.categories.map((c) => (
                <li key={c.categoryId}>
                  <span className="font-medium">{c.name}</span>:{' '}
                  {c.status === 'blocked' ? <span className="text-destructive">não alterada. {c.reason}</span>
                    : c.status === 'unchanged' ? 'já usava este critério.'
                    : c.reseeded > 0 ? `eliminatória ressorteada (${c.reseeded} ${c.reseeded === 1 ? 'vaga' : 'vagas'}).` : 'aplicado, sem mudar a eliminatória.'}
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <div className="space-y-4">
            <Field label="Aplicar em">
              {(props) => (
                <select {...props} value={scope} onChange={(e) => setScope(e.target.value)} className={FIELD_CONTROL_CLASS}>
                  <option value={WHOLE}>Campeonato inteiro</option>
                  {eligible.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              )}
            </Field>
            <ChoiceGroup
              legend="Critério"
              value={rule}
              onChange={setRule}
              options={TIEBREAK_RULES.map((r) => ({
                value: r,
                label: `${TIEBREAK_LABELS[r].label}. ${TIEBREAK_LABELS[r].hint}`,
                labelFromContent: true,
                content: (
                  <span className="flex flex-col text-left">
                    <span className="text-sm font-medium">{TIEBREAK_LABELS[r].label}</span>
                    <span className="text-xs">{TIEBREAK_LABELS[r].hint}</span>
                  </span>
                ),
              }))}
              optionClassName="rounded-lg px-3 py-2"
            />
            <p className="rounded-lg border border-warning/30 bg-warning/10 p-3 text-xs text-warning">
              Ao aplicar, a eliminatória que ainda não foi jogada é ressorteada com a nova classificação dos grupos. Categoria com jogo da eliminatória
              já em andamento ou concluído e com vaga que mudaria fica como está (corrija os resultados antes).
            </p>
            {apply.isError && <p role="alert" className="text-sm font-medium text-destructive">{apply.error.message}</p>}
          </div>
        )}

        <DialogFooter>
          <Button type="button" variant="outline" onClick={close} disabled={apply.isPending}>{result ? 'Fechar' : 'Cancelar'}</Button>
          {!result && <Button type="button" onClick={() => apply.mutate()} disabled={apply.isPending || eligible.length === 0}>{apply.isPending ? 'Aplicando...' : 'Aplicar e ressortear'}</Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
