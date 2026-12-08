'use client'

import { useEffect, useState } from 'react'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { Paginated } from '@birdie-atlas/types'
import { ApiError, apiFetch } from '@/lib/api'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Field, FIELD_CONTROL_CLASS } from '@/components/ui/field'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { AthleteSelector } from '@/components/pairs/pair-form-modal'
import { Pager } from '@/components/shared/pager'
import { EmptyNotice, ErrorNotice } from '@/components/public/notices'
import { ROWS } from '@/components/public/rows'
import { Skeleton } from '@/components/ui/skeleton'

type Guest = { id: string; name: string; gender: 'M' | 'F'; birthYear: number | null }
type Target = { id: string; name: string; gender: 'M' | 'F' }

function MergeGuestDialog({ guest, onClose, onMerged }: { guest: Guest | null; onClose: () => void; onMerged: (message: string) => void }) {
  const [target, setTarget] = useState<Target | null>(null)
  const queryClient = useQueryClient()
  useEffect(() => { setTarget(null) }, [guest])

  const merge = useMutation({
    mutationFn: () => apiFetch<{ target: { name: string } }>(`/athletes/${guest!.id}/merge`, { method: 'POST', json: { targetAthleteId: target!.id } }),
    // O erro aparece dentro do diálogo (com as categorias em conflito), não no aviso global.
    onError: () => {},
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: ['athletes'] })
      onMerged(`${guest!.name} agora é ${res.target.name}: inscrições e duplas foram transferidas.`)
      onClose()
    },
  })
  useEffect(() => { merge.reset() }, [guest, target]) // eslint-disable-line react-hooks/exhaustive-deps

  const conflict = merge.error instanceof ApiError ? (merge.error.details as { categories?: string[] } | undefined)?.categories : undefined

  return (
    <Dialog open={guest !== null} onOpenChange={(open) => { if (!open) onClose() }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Juntar {guest?.name} com atleta cadastrado</DialogTitle>
          <DialogDescription>
            As inscrições e duplas do avulso passam para o atleta escolhido, e o avulso deixa de existir. Não dá para desfazer.
          </DialogDescription>
        </DialogHeader>
        <AthleteSelector label="Atleta cadastrado" value={target} onChange={setTarget} gender={guest?.gender} inline />
        {merge.error && (
          <div role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive">
            <p>{merge.error.message}</p>
            {conflict && conflict.length > 0 && <p className="mt-1">Categorias: {conflict.join(', ')}.</p>}
          </div>
        )}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>Cancelar</Button>
          <Button type="button" disabled={!target || merge.isPending} onClick={() => merge.mutate()}>
            {merge.isPending ? 'Juntando…' : merge.error && !(merge.error instanceof ApiError) ? 'Tentar de novo' : 'Juntar'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

type DuplicatesResult = {
  dryRun: boolean
  pairs: { guestId: string; name: string; targetId: string; targetName: string; targetGuest: boolean }[]
  merged: number
  skipped: { guestId: string; name: string; code: string; error: string }[]
}

/** Junta de uma vez os avulsos de mesmo nome de um cadastrado (ou de outro avulso): lista antes, aplica na confirmação. */
function MergeDuplicatesDialog({ open, onClose, onMerged }: { open: boolean; onClose: () => void; onMerged: (message: string) => void }) {
  const queryClient = useQueryClient()
  const preview = useQuery<DuplicatesResult>({
    queryKey: ['athletes', 'guest-duplicates'],
    queryFn: () => apiFetch('/athletes/guests/merge-duplicates', { method: 'POST', json: { dryRun: true } }),
    enabled: open,
    gcTime: 0,
  })
  const apply = useMutation({
    mutationFn: () => apiFetch<DuplicatesResult>('/athletes/guests/merge-duplicates', { method: 'POST', json: { dryRun: false } }),
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: ['athletes'] })
      onMerged(`${res.merged} avulso(s) juntado(s)${res.skipped.length ? `; ${res.skipped.length} pulado(s) por conflito` : ''}.`)
    },
  })
  const pairs = preview.data?.pairs ?? []
  const done = apply.data

  return (
    <Dialog open={open} onOpenChange={(value) => { if (!value && !apply.isPending) { apply.reset(); onClose() } }}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Juntar avulsos repetidos</DialogTitle>
          <DialogDescription>
            Avulsos com o mesmo nome e gênero de um atleta cadastrado (ou de um avulso mais antigo) são a mesma pessoa: as inscrições passam
            para o cadastro e o avulso deixa de existir. Não dá para desfazer. Homônimos com anos de nascimento diferentes não entram.
          </DialogDescription>
        </DialogHeader>
        {preview.isLoading ? (
          <p role="status" className="text-sm text-muted-foreground">Procurando repetidos…</p>
        ) : preview.error ? (
          <p role="alert" className="text-sm text-destructive">Não foi possível procurar: {preview.error.message}</p>
        ) : done ? (
          <div role="status" className="space-y-2 text-sm">
            <p className="font-medium">{done.merged} avulso(s) juntado(s).</p>
            {done.skipped.length > 0 && (
              <ul className="list-disc space-y-1 pl-5 text-muted-foreground">
                {done.skipped.map((s) => <li key={s.guestId}>{s.name}: {s.error}</li>)}
              </ul>
            )}
          </div>
        ) : pairs.length === 0 ? (
          <p role="status" className="text-sm">Nenhum avulso repetido.</p>
        ) : (
          <ul className="max-h-72 divide-y divide-border overflow-y-auto rounded-lg border border-border text-sm">
            {pairs.map((p) => (
              <li key={p.guestId} className="flex flex-wrap items-center gap-x-2 px-3 py-2">
                <del className="text-muted-foreground"><span className="sr-only">Avulso: </span>{p.name}</del>
                <span aria-hidden="true">→</span>
                <ins className="font-semibold no-underline"><span className="sr-only">Passa a ser: </span>{p.targetName}{p.targetGuest ? ' (avulso)' : ' (cadastrado)'}</ins>
              </li>
            ))}
          </ul>
        )}
        {apply.error && <p role="alert" className="text-sm text-destructive">{apply.error.message}</p>}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => { apply.reset(); onClose() }} disabled={apply.isPending}>{done ? 'Fechar' : 'Cancelar'}</Button>
          {!done && (
            <Button type="button" disabled={pairs.length === 0 || apply.isPending || preview.isLoading} onClick={() => apply.mutate()}>
              {apply.isPending ? 'Juntando…' : `Juntar ${pairs.length || ''} avulso(s)`.trim()}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/**
 * Avulsos (jogadores de amistoso sem cadastro): lista e junção com um atleta cadastrado.
 * `GET /athletes?guest=true` e `POST /athletes/:id/merge`.
 */
export function GuestsPanel() {
  const [search, setSearch] = useState('')
  const [debounced, setDebounced] = useState('')
  const [page, setPage] = useState(1)
  const [merging, setMerging] = useState<Guest | null>(null)
  const [duplicatesOpen, setDuplicatesOpen] = useState(false)
  const [notice, setNotice] = useState('')

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(search.trim()), 250)
    return () => clearTimeout(timer)
  }, [search])
  useEffect(() => { setPage(1) }, [debounced])

  const { data, isLoading, error, refetch } = useQuery<Paginated<Guest>>({
    queryKey: ['athletes', 'guests', page, debounced],
    queryFn: () => {
      const params = new URLSearchParams({ guest: 'true', page: String(page), pageSize: '25' })
      if (debounced) params.set('search', debounced)
      return apiFetch(`/athletes?${params}`)
    },
    placeholderData: keepPreviousData,
  })

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        Jogadores inscritos só pelo nome em torneios amistosos. Junte um avulso ao atleta cadastrado quando for a mesma pessoa.
      </p>
      <div className="flex flex-wrap items-end gap-3">
        <div className="w-full max-w-sm">
          <Field label="Buscar avulso">
            {(props) => <input {...props} type="search" value={search} onChange={(e) => setSearch(e.target.value)} className={FIELD_CONTROL_CLASS} />}
          </Field>
        </div>
        <Button type="button" variant="outline" onClick={() => { setNotice(''); setDuplicatesOpen(true) }}>Juntar repetidos</Button>
      </div>
      <p role="status" className={cn('text-sm', notice ? 'text-foreground' : 'sr-only')}>{notice}</p>

      {error && !data ? (
        <div className="space-y-2">
          <ErrorNotice>Não foi possível carregar os avulsos: {error.message}</ErrorNotice>
          <Button type="button" variant="outline" onClick={() => void refetch()}>Tentar de novo</Button>
        </div>
      ) : isLoading || !data ? (
        <div role="status" className="space-y-2">
          <span className="sr-only">Carregando avulsos…</span>
          {[0, 1, 2].map((i) => <Skeleton key={i} className="h-14 w-full" />)}
        </div>
      ) : data.data.length === 0 ? (
        <EmptyNotice>{debounced ? 'Nenhum avulso com esse nome.' : 'Nenhum jogador avulso. Eles surgem ao inscrever pelo nome em torneios amistosos.'}</EmptyNotice>
      ) : (
        <>
          <ul className={ROWS}>
            {data.data.map((g) => (
              <li key={g.id} className="flex min-h-12 flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2">
                <span className="min-w-0 flex-1">
                  <span className="block break-words font-medium">{g.name}</span>
                  <span className="block text-xs text-muted-foreground">
                    {g.gender === 'M' ? 'Masculino' : 'Feminino'}{g.birthYear ? ` · nascido em ${g.birthYear}` : ''}
                  </span>
                </span>
                <Button type="button" variant="outline" onClick={() => { setNotice(''); setMerging(g) }}>
                  Juntar com atleta
                </Button>
              </li>
            ))}
          </ul>
          <Pager pagination={data.pagination} onPageChange={setPage} />
        </>
      )}

      <MergeDuplicatesDialog open={duplicatesOpen} onClose={() => setDuplicatesOpen(false)} onMerged={setNotice} />
      <MergeGuestDialog guest={merging} onClose={() => setMerging(null)} onMerged={setNotice} />
    </div>
  )
}
