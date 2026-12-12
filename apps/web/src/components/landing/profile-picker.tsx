'use client'

import Link from 'next/link'
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { Paginated } from '@birdie-atlas/types'
import { EmptyNotice, ErrorNotice } from '@/components/public/notices'
import { ROWS, ROW_LINK } from '@/components/public/rows'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { ApiError, apiFetch } from '@/lib/api'
import { STALE_MS } from '@/lib/landing'
import { TYPE_LABEL, type Tenant } from '@/lib/public-data'
import { cn } from '@/lib/utils'

const VISIBLE_PROFILES = 6

/** Erro de validação (4xx) explica o problema; falha do servidor ou da rede não diz nada útil ao torcedor. */
export function errorText(err: unknown, fallback: string): string {
  return err instanceof ApiError && err.status >= 400 && err.status < 500 ? err.message : fallback
}

/** Só 5xx e rede merecem nova tentativa automática. */
function retryable(count: number, err: unknown): boolean {
  return count < 1 && !(err instanceof ApiError && err.status >= 400 && err.status < 500)
}

/** Perfis do cartão (docs/PLANO_LANDING.md, 5.2 e 5.3). `initialTenants` vem do servidor; sem ele o cartão busca no navegador. */
export function useLandingProfiles(initialTenants: Tenant[] | null) {
  return useQuery({
    queryKey: ['landing', 'profiles'],
    queryFn: async ({ signal }) => (await apiFetch<Paginated<Tenant>>('/tenants?pageSize=100', { signal })).data,
    initialData: initialTenants ?? undefined,
    staleTime: STALE_MS,
    retry: retryable,
  })
}

/** Lista de perfis do cartão com carregando, erro, vazio e "Ver todos"; `href` decide para onde cada perfil leva. */
export function ProfilePicker({ profiles, href }: { profiles: ReturnType<typeof useLandingProfiles>; href: (slug: string) => string }) {
  const tenants = profiles.data ?? []
  const [expanded, setExpanded] = useState(false)
  const shown = expanded ? tenants : tenants.slice(0, VISIBLE_PROFILES)
  const retry = () => void profiles.refetch()

  return (
    <section aria-labelledby="landing-perfis-titulo" className="space-y-2">
      <h3 id="landing-perfis-titulo" className="text-sm font-semibold">
        Perfis
      </h3>
      {profiles.isPending && (
        <div data-testid="landing-perfis-carregando" className="space-y-2">
          <p className="sr-only">Carregando perfis…</p>
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-14 w-full" />
          ))}
        </div>
      )}
      {profiles.isError && (
        <div className="space-y-2">
          <ErrorNotice>{errorText(profiles.error, 'Não foi possível carregar os perfis.')}</ErrorNotice>
          <Button type="button" variant="outline" className="w-full" disabled={profiles.isFetching} onClick={retry}>
            {profiles.isFetching ? 'Tentando…' : 'Tentar de novo'}
          </Button>
        </div>
      )}
      {profiles.isSuccess && tenants.length === 0 && <EmptyNotice>Nenhum perfil publicado ainda.</EmptyNotice>}
      {shown.length > 0 && (
        <ul className={ROWS}>
          {shown.map((t) => (
            <li key={t.id} className="min-w-0">
              <Link href={href(t.slug)} className={cn('flex min-h-14 items-center gap-3 px-4 py-2 font-medium', ROW_LINK)}>
                <span className="min-w-0 flex-1 break-words">{t.name}</span>
                <span className="shrink-0 text-xs font-normal text-muted-foreground">{TYPE_LABEL[t.type]}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {tenants.length > VISIBLE_PROFILES && (
        <Button type="button" variant="ghost" aria-expanded={expanded} className="-ml-2 h-11 px-2" onClick={() => setExpanded((v) => !v)}>
          {expanded ? 'Ver menos' : `Ver todos (${tenants.length})`}
        </Button>
      )}
    </section>
  )
}
