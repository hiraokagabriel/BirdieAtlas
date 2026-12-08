'use client'

import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { apiFetch } from '@/lib/api'
import { bulkSummary, type BulkAction, type BulkResult } from '@/lib/athlete-admin'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'

/** Barra das ações em lote sobre os atletas marcados: ativar, desativar e excluir (com confirmação e relatório). */
export function BulkActionsBar({ ids, onClear }: { ids: readonly string[]; onClear: () => void }) {
  const queryClient = useQueryClient()
  const [confirming, setConfirming] = useState(false)
  const [report, setReport] = useState<{ action: BulkAction; result: BulkResult } | null>(null)

  const run = useMutation({
    mutationFn: (action: BulkAction) => apiFetch<BulkResult>('/athletes/bulk', { method: 'POST', json: { ids, action } }).then((result) => ({ action, result })),
    onSuccess: (outcome) => {
      setReport(outcome)
      setConfirming(false)
      onClear()
      void queryClient.invalidateQueries({ queryKey: ['athletes'] })
    },
  })

  if (ids.length === 0 && !report) return null
  return (
    <div role="region" aria-label="Ações em lote" className="sticky bottom-3 z-10 flex flex-wrap items-center gap-2 rounded-xl border border-border bg-card p-3 shadow-md">
      {ids.length > 0 ? (
        <>
          <p role="status" className="mr-auto text-sm font-medium">{ids.length} selecionado{ids.length > 1 ? 's' : ''}</p>
          <Button variant="outline" size="sm" onClick={() => run.mutate('activate')} disabled={run.isPending}>Ativar</Button>
          <Button variant="outline" size="sm" onClick={() => run.mutate('deactivate')} disabled={run.isPending}>Desativar</Button>
          <Button variant="destructive" size="sm" onClick={() => setConfirming(true)} disabled={run.isPending}>Excluir</Button>
          <Button variant="outline" size="sm" onClick={onClear} disabled={run.isPending}>Limpar seleção</Button>
        </>
      ) : null}
      {run.isError && <p role="alert" className="basis-full text-sm text-destructive">{run.error.message}</p>}
      {report && (
        <div role="status" className="basis-full space-y-1 text-sm">
          <p>{bulkSummary(report.action, report.result)}</p>
          {report.result.failed.length > 0 && (
            <ul className="list-disc pl-5 text-muted-foreground">
              {report.result.failed.slice(0, 5).map((f) => <li key={f.id}><span className="font-medium text-foreground">{f.name ?? f.id}:</span> {f.error}</li>)}
              {report.result.failed.length > 5 && <li>e mais {report.result.failed.length - 5}.</li>}
            </ul>
          )}
          <Button variant="outline" size="sm" onClick={() => setReport(null)}>Fechar</Button>
        </div>
      )}

      {confirming && (
        <Dialog open onOpenChange={(open) => !open && !run.isPending && setConfirming(false)}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>Excluir {ids.length} atleta{ids.length > 1 ? 's' : ''}?</DialogTitle>
              <DialogDescription>
                Quem estiver inscrito em alguma categoria ou em ranking não é excluído e aparece no relatório. Os demais vão para a Lixeira e podem ser restaurados.
              </DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button variant="outline" onClick={() => setConfirming(false)} disabled={run.isPending}>Cancelar</Button>
              <Button variant="destructive" onClick={() => run.mutate('delete')} disabled={run.isPending}>{run.isPending ? 'Excluindo...' : 'Sim, excluir'}</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  )
}
