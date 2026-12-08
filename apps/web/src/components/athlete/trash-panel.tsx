'use client'

import { useState } from 'react'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { Paginated } from '@birdie-atlas/types'
import { apiFetch } from '@/lib/api'
import { ErrorNotice, EmptyNotice } from '@/components/public/notices'
import { Pager } from '@/components/shared/pager'
import { Button } from '@/components/ui/button'
import type { AthleteRow } from './athletes-view'

/** Lixeira: atletas excluídos, com "Restaurar". */
export function TrashPanel() {
  const queryClient = useQueryClient()
  const [page, setPage] = useState(1)
  const { data, error, isLoading } = useQuery<Paginated<AthleteRow>>({
    queryKey: ['athletes', 'trash', page],
    queryFn: () => apiFetch(`/athletes?deleted=true&page=${page}&pageSize=25`),
    placeholderData: keepPreviousData,
  })
  const restore = useMutation({
    mutationFn: (id: string) => apiFetch(`/athletes/${id}/restore`, { method: 'POST' }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['athletes'] }),
  })

  if (error && !data) return <ErrorNotice>Não foi possível carregar a lixeira: {error.message}</ErrorNotice>
  if (isLoading || !data) return <p role="status" className="p-8 text-sm text-muted-foreground">Carregando...</p>
  if (data.data.length === 0) return <EmptyNotice>A lixeira está vazia.</EmptyNotice>
  return (
    <div className="space-y-4">
      {restore.isError && <p role="alert" className="text-sm text-destructive">{restore.error.message}</p>}
      <ul className="divide-y divide-border rounded-xl border border-border">
        {data.data.map((a) => (
          <li key={a.id} className="flex items-center justify-between gap-3 px-4 py-3">
            <div>
              <p className="text-sm font-medium">{a.name}</p>
              <p className="text-xs text-muted-foreground">Código {a.publicCode} · {a.clubName ?? 'Sem clube'}</p>
            </div>
            <Button variant="outline" size="sm" onClick={() => restore.mutate(a.id)} disabled={restore.isPending}>
              Restaurar<span className="sr-only"> {a.name}</span>
            </Button>
          </li>
        ))}
      </ul>
      <Pager pagination={data.pagination} onPageChange={setPage} />
    </div>
  )
}
