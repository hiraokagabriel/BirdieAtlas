'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { Paginated } from '@birdie-atlas/types'
import { Eye, EyeOff, History, Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Field, FIELD_CONTROL_CLASS } from '@/components/ui/field'
import { apiFetch } from '@/lib/api'
import { profilePath } from '@/lib/profile'
import { useProfileSlug } from '@/lib/use-profile-slug'

type Counts = { categories: number; registrations: number; matches: number; results: number }
type Snapshot = { id: string; label: string; kind: string; createdAt: string; counts: Counts }

const countsText = (c: Counts) => `${c.categories} categorias, ${c.registrations} inscrições, ${c.matches} partidas, ${c.results} sets`
const when = (iso: string) => new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })

/** Mostra ou esconde o torneio do portal público. Oculto: só o admin vê. */
export function VisibilityButton({ tournamentId, hidden, onChanged }: { tournamentId: string; hidden: boolean; onChanged: () => void }) {
  const toggle = useMutation({
    mutationFn: () => apiFetch(`/tournaments/${tournamentId}`, { method: 'PUT', json: { hidden: !hidden } }),
    onSuccess: onChanged,
  })
  return (
    <div className="flex flex-col">
      <Button type="button" variant="outline" aria-pressed={hidden} disabled={toggle.isPending} onClick={() => toggle.mutate()}>
        {hidden ? <Eye className="mr-2 size-4" aria-hidden="true" /> : <EyeOff className="mr-2 size-4" aria-hidden="true" />}
        {hidden ? 'Mostrar no portal' : 'Ocultar do público'}
      </Button>
      {toggle.error && <p role="alert" className="mt-1 text-xs text-destructive">{toggle.error.message}</p>}
    </div>
  )
}

type Pending =
  | { kind: 'restore'; snapshot: Snapshot }
  | { kind: 'import'; sourceId: string; sourceName: string }
  | null

/**
 * Pontos de restauração, cópia do torneio e importação de outro torneio (em geral a cópia de teste). Tudo é refeito pela API
 * numa transação; restaurar e importar guardam antes o estado atual como ponto de restauração automático.
 */
export function TournamentToolsDialog({ tournamentId, tournamentName, canReplace, onChanged }: {
  tournamentId: string
  tournamentName: string
  /** Restaurar e importar não valem em torneio encerrado/cancelado nem com pontos distribuídos. */
  canReplace: boolean
  onChanged: () => void
}) {
  const [open, setOpen] = useState(false)
  const [label, setLabel] = useState('')
  const [copyName, setCopyName] = useState('')
  const [sourceId, setSourceId] = useState('')
  const [pending, setPending] = useState<Pending>(null)
  const [notice, setNotice] = useState('')
  const queryClient = useQueryClient()
  const router = useRouter()
  const perfil = useProfileSlug()

  const snapshots = useQuery({
    queryKey: ['tournament-snapshots', tournamentId],
    queryFn: () => apiFetch<{ data: Snapshot[] }>(`/tournaments/${tournamentId}/snapshots`),
    enabled: open,
  })
  const others = useQuery({
    queryKey: ['tournaments', 'import-sources'],
    queryFn: () => apiFetch<Paginated<{ id: string; name: string; hidden?: boolean }>>('/tournaments?pageSize=100'),
    enabled: open,
  })
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['tournament-snapshots', tournamentId] })
    void queryClient.invalidateQueries()
    onChanged()
  }

  const create = useMutation({
    mutationFn: () => apiFetch<Snapshot>(`/tournaments/${tournamentId}/snapshots`, { method: 'POST', json: label.trim() ? { label: label.trim() } : {} }),
    onSuccess: (s) => { setLabel(''); setNotice(`Ponto salvo: ${s.label}.`); refresh() },
  })
  const remove = useMutation({
    mutationFn: (id: string) => apiFetch(`/tournaments/${tournamentId}/snapshots/${id}`, { method: 'DELETE' }),
    onSuccess: () => { setNotice('Ponto excluído.'); refresh() },
  })
  const duplicate = useMutation({
    mutationFn: () => apiFetch<{ id: string; name: string }>(`/tournaments/${tournamentId}/duplicate`, { method: 'POST', json: copyName.trim() ? { name: copyName.trim() } : {} }),
    onSuccess: (copy) => {
      void queryClient.invalidateQueries({ queryKey: ['tournaments'] })
      router.push(profilePath(perfil, `/admin/tournaments/${copy.id}`))
    },
  })
  const apply = useMutation({
    mutationFn: (p: NonNullable<Pending>) => p.kind === 'restore'
      ? apiFetch(`/tournaments/${tournamentId}/snapshots/${p.snapshot.id}/restore`, { method: 'POST' })
      : apiFetch(`/tournaments/${tournamentId}/import-from`, { method: 'POST', json: { sourceTournamentId: p.sourceId } }),
    onSuccess: (_data, p) => {
      setNotice(p.kind === 'restore' ? `Torneio restaurado para «${p.snapshot.label}». O estado anterior ficou salvo como ponto automático.` : `Dados importados de «${p.sourceName}». O estado anterior ficou salvo como ponto automático.`)
      setPending(null)
      refresh()
    },
  })

  const sources = (others.data?.data ?? []).filter((t) => t.id !== tournamentId)
  const error = create.error ?? remove.error ?? duplicate.error

  return (
    <>
      <Button type="button" variant="outline" onClick={() => { setNotice(''); setOpen(true) }}>
        <History className="mr-2 size-4" aria-hidden="true" />
        Restauração e cópias
      </Button>

      <Dialog open={open} onOpenChange={(value) => { if (!value && !apply.isPending) { setOpen(false); setPending(null) } }}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Restauração e cópias</DialogTitle>
            <DialogDescription>
              Salve o estado do campeonato antes de uma mudança grande (sorteio, novo sorteio), duplique-o para testar sem risco e traga os dados de
              volta ao original se precisar.
            </DialogDescription>
          </DialogHeader>

          <p role="status" className={notice ? 'rounded-lg border border-border bg-muted/40 p-3 text-sm' : 'sr-only'}>{notice}</p>
          {error && <p role="alert" className="text-sm text-destructive">{error.message}</p>}

          <section className="space-y-3" aria-labelledby="snap-title">
            <h3 id="snap-title" className="text-base font-semibold">Pontos de restauração</h3>
            <div className="flex flex-wrap items-end gap-2">
              <div className="min-w-0 flex-1">
                <Field label="Nome do ponto (opcional)">
                  {(props) => <input {...props} value={label} maxLength={120} onChange={(e) => setLabel(e.target.value)} placeholder="Ex.: Antes do sorteio" className={FIELD_CONTROL_CLASS} />}
                </Field>
              </div>
              <Button type="button" disabled={create.isPending} onClick={() => create.mutate()}>
                {create.isPending ? <><Loader2 className="mr-2 size-4 animate-spin" aria-hidden="true" />Salvando...</> : 'Salvar estado atual'}
              </Button>
            </div>
            {snapshots.isLoading ? (
              <p role="status" className="text-sm text-muted-foreground">Carregando pontos…</p>
            ) : snapshots.error ? (
              <p role="alert" className="text-sm text-destructive">Não foi possível carregar: {snapshots.error.message}</p>
            ) : (snapshots.data?.data.length ?? 0) === 0 ? (
              <p className="text-sm text-muted-foreground">Nenhum ponto salvo ainda.</p>
            ) : (
              <ul className="divide-y divide-border rounded-lg border border-border">
                {snapshots.data!.data.map((s) => (
                  <li key={s.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2">
                    <span className="min-w-0 flex-1">
                      <span className="block break-words text-sm font-medium">{s.label}{s.kind === 'auto' ? ' (automático)' : ''}</span>
                      <span className="block text-xs text-muted-foreground">{when(s.createdAt)} · {countsText(s.counts)}</span>
                    </span>
                    <Button type="button" variant="outline" size="sm" disabled={!canReplace} onClick={() => setPending({ kind: 'restore', snapshot: s })}>Restaurar</Button>
                    <Button type="button" variant="ghost" size="sm" disabled={remove.isPending} onClick={() => remove.mutate(s.id)}>
                      Excluir<span className="sr-only"> {s.label}</span>
                    </Button>
                  </li>
                ))}
              </ul>
            )}
            {!canReplace && <p className="text-xs text-muted-foreground">Restaurar e importar ficam indisponíveis com o torneio encerrado, cancelado ou com pontos já distribuídos.</p>}
          </section>

          <section className="space-y-3" aria-labelledby="copy-title">
            <h3 id="copy-title" className="text-base font-semibold">Duplicar para testes</h3>
            <p className="text-sm text-muted-foreground">
              Cria um segundo torneio com os mesmos dados (categorias, inscrições, chaves e resultados), independente do original e oculto do público.
              Atletas e duplas são os mesmos cadastros.
            </p>
            <div className="flex flex-wrap items-end gap-2">
              <div className="min-w-0 flex-1">
                <Field label="Nome da cópia (opcional)">
                  {(props) => <input {...props} value={copyName} maxLength={160} onChange={(e) => setCopyName(e.target.value)} placeholder={`${tournamentName} (cópia)`} className={FIELD_CONTROL_CLASS} />}
                </Field>
              </div>
              <Button type="button" disabled={duplicate.isPending} onClick={() => duplicate.mutate()}>
                {duplicate.isPending ? <><Loader2 className="mr-2 size-4 animate-spin" aria-hidden="true" />Duplicando...</> : 'Duplicar torneio'}
              </Button>
            </div>
          </section>

          <section className="space-y-3" aria-labelledby="import-title">
            <h3 id="import-title" className="text-base font-semibold">Trazer dados de outro torneio</h3>
            <p className="text-sm text-muted-foreground">
              Troca categorias, inscrições, chaves e resultados deste torneio pelos do torneio escolhido (por exemplo, a cópia testada). O estado atual é
              salvo antes como ponto de restauração.
            </p>
            <div className="flex flex-wrap items-end gap-2">
              <div className="min-w-0 flex-1">
                <Field label="Torneio de origem">
                  {(props) => (
                    <select {...props} value={sourceId} onChange={(e) => setSourceId(e.target.value)} className={FIELD_CONTROL_CLASS}>
                      <option value="">Escolha…</option>
                      {sources.map((t) => <option key={t.id} value={t.id}>{t.name}{t.hidden ? ' (oculto)' : ''}</option>)}
                    </select>
                  )}
                </Field>
              </div>
              <Button
                type="button"
                variant="outline"
                disabled={!canReplace || !sourceId}
                onClick={() => setPending({ kind: 'import', sourceId, sourceName: sources.find((t) => t.id === sourceId)?.name ?? '' })}
              >
                Importar…
              </Button>
            </div>
          </section>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>Fechar</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {pending && (
        <Dialog open onOpenChange={(value) => { if (!value && !apply.isPending) { setPending(null); apply.reset() } }}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>{pending.kind === 'restore' ? 'Restaurar este ponto?' : 'Importar os dados deste torneio?'}</DialogTitle>
              <DialogDescription>
                {pending.kind === 'restore'
                  ? `O torneio volta ao estado de «${pending.snapshot.label}» (${when(pending.snapshot.createdAt)}). Chaves, partidas e resultados feitos depois serão substituídos, e inscrições e categorias criadas depois serão excluídas.`
                  : `As categorias, inscrições, chaves e resultados de «${tournamentName}» serão substituídos pelos de «${pending.sourceName}». Os ids de partidas e categorias mudam: súmulas e QR codes antigos deixam de valer.`}
                {' '}O estado atual fica salvo como ponto automático.
              </DialogDescription>
            </DialogHeader>
            {apply.error && <p role="alert" className="text-sm text-destructive">{apply.error.message}</p>}
            <DialogFooter>
              <Button type="button" variant="outline" disabled={apply.isPending} onClick={() => { setPending(null); apply.reset() }}>Voltar</Button>
              <Button type="button" disabled={apply.isPending} onClick={() => apply.mutate(pending)}>
                {apply.isPending ? <><Loader2 className="mr-2 size-4 animate-spin" aria-hidden="true" />Aplicando...</> : pending.kind === 'restore' ? 'Sim, restaurar' : 'Sim, importar'}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </>
  )
}
