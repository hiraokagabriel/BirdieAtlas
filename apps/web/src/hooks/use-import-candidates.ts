'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { apiFetch } from '@/lib/api'
import { useDebounced } from '@/hooks/use-athlete-search'

export interface ImportCandidate {
  id: string
  publicCode: number
  name: string
  gender: 'M' | 'F'
  nationality: string | null
  photoUrl: string | null
  tenantName: string
  tenantSlug: string
}

export interface ImportPerson {
  name?: string
  birthYear?: number
  code?: string
}

const BATCH = 200
const CODE_RE = /^[1-9]\d{5}$/

/** Candidatos de outros perfis para várias pessoas (CSV); em lotes de 200, alinhado a `people`. */
export async function fetchImportCandidates(people: ImportPerson[]): Promise<ImportCandidate[][]> {
  const out: ImportCandidate[][] = []
  for (let i = 0; i < people.length; i += BATCH) {
    const res = await apiFetch<{ data: ImportCandidate[][] }>('/athletes/import-candidates', {
      method: 'POST',
      json: { people: people.slice(i, i + BATCH) },
    })
    out.push(...res.data)
  }
  return out
}

/** Busca (com debounce) de atleta já cadastrado em outro perfil, por código ou por nome e ano. */
export function useImportCandidates(person: { name: string; birthYear: string; code: string }) {
  const debounced = useDebounced(
    { name: person.name.trim(), birthYear: person.birthYear.trim(), code: person.code.trim() },
    400,
  )
  const byCode = CODE_RE.test(debounced.code)
  const byName = debounced.name.length >= 2 && /^\d{4}$/.test(debounced.birthYear)

  return useQuery({
    refetchOnWindowFocus: false,
    queryKey: ['athletes', 'import-candidates', debounced.code, debounced.name, debounced.birthYear],
    enabled: byCode || byName,
    queryFn: async () => {
      const p: ImportPerson = byCode
        ? { code: debounced.code }
        : { name: debounced.name, birthYear: Number(debounced.birthYear) }
      return (await fetchImportCandidates([p]))[0] ?? []
    },
  })
}

export function useImportFromProfile() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: { sourceAthleteId: string; birthYear?: number }) =>
      apiFetch('/athletes/import-from-profile', { method: 'POST', json: input }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['athletes'] }),
  })
}
