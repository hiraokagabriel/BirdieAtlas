'use client'

import { useEffect, useState } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import type { Paginated } from '@birdie-atlas/types'
import { apiFetch } from '@/lib/api'

export interface AthleteOption {
  id: string
  name: string
  gender: 'M' | 'F'
  clubName: string | null
}

/** Texto do atleta nos seletores: o clube desambigua nomes iguais ("Sem clube" quando não há afiliação atual). */
export function athleteOptionLabel(a: Pick<AthleteOption, 'name' | 'clubName'>): string {
  return `${a.name} · ${a.clubName ?? 'Sem clube'}`
}

/** Máximo que a API devolve por página; pickers pedem para refinar a busca além disso. */
export const ATHLETE_SEARCH_LIMIT = 100

export function useDebounced<T>(value: T, delayMs: number): T {
  const [debounced, setDebounced] = useState(value)
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delayMs)
    return () => clearTimeout(timer)
  }, [value, delayMs])
  return debounced
}

/** A partir deste tamanho a busca também traz os avulsos (jogadores de amistoso já inscritos). */
export const GUEST_SEARCH_MIN_LENGTH = 3

/**
 * Busca de atletas no servidor para pickers (nome, filtro opcional de gênero).
 * Com `includeGuests`, termos de 3+ letras também buscam os avulsos do perfil, listados depois dos cadastrados.
 */
export function useAthleteSearch(search: string, gender?: 'M' | 'F', options: { includeGuests?: boolean } = {}) {
  const term = useDebounced(search.trim(), 250)
  const searchGuests = Boolean(options.includeGuests) && term.length >= GUEST_SEARCH_MIN_LENGTH

  const guestQuery = useQuery({
    queryKey: ['athletes', 'search', 'guest', term, gender ?? 'any'],
    queryFn: () => {
      const params = new URLSearchParams({ pageSize: String(ATHLETE_SEARCH_LIMIT), guest: 'true', search: term })
      if (gender) params.set('gender', gender)
      return apiFetch<Paginated<AthleteOption>>(`/athletes?${params}`)
    },
    enabled: searchGuests,
  })

  const query = useQuery({
    queryKey: ['athletes', 'search', term, gender ?? 'any'],
    queryFn: () => {
      const params = new URLSearchParams({ pageSize: String(ATHLETE_SEARCH_LIMIT) })
      if (term) params.set('search', term)
      if (gender) params.set('gender', gender)
      return apiFetch<Paginated<AthleteOption>>(`/athletes?${params}`)
    },
    placeholderData: keepPreviousData,
  })

  const guests = searchGuests ? guestQuery.data?.data ?? [] : []
  return {
    athletes: [...(query.data?.data ?? []), ...guests],
    total: query.data?.pagination.total ?? 0,
    isLoading: query.isLoading || (searchGuests && guestQuery.isLoading),
    error: query.error ?? (searchGuests ? guestQuery.error : null),
  }
}
