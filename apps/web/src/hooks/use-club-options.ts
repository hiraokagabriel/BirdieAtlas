'use client'

import { useQuery } from '@tanstack/react-query'
import type { Paginated } from '@birdie-atlas/types'
import { apiFetch } from '@/lib/api'

export type ClubOption = { id: string; name: string }

/** Todos os clubes do perfil (a lista da API é paginada em 100), em ordem de nome. */
export function useClubOptions() {
  return useQuery({
    queryKey: ['clubs', 'options'],
    queryFn: async () => {
      const clubs: ClubOption[] = []
      for (let page = 1; page <= 20; page++) {
        const r = await apiFetch<Paginated<ClubOption>>(`/clubs?pageSize=100&page=${page}`)
        clubs.push(...r.data.map((c) => ({ id: c.id, name: c.name })))
        if (clubs.length >= r.pagination.total || r.data.length === 0) break
      }
      return clubs.sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'))
    },
    staleTime: 60_000,
  })
}
