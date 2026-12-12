'use client'

import Link from 'next/link'
import { useCallback, useState, type Ref } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ChevronRight } from 'lucide-react'
import type { Paginated } from '@birdie-atlas/types'
import { freshLiveMatches } from '@birdie-atlas/validators'
import { User } from '@/components/icons/ba'
import { ProfilePicker, errorText, useLandingProfiles } from '@/components/landing/profile-picker'
import { EmptyNotice, ErrorNotice } from '@/components/public/notices'
import { ROWS, ROW_LINK } from '@/components/public/rows'
import { Button } from '@/components/ui/button'
import { Field, FIELD_CONTROL_CLASS } from '@/components/ui/field'
import { Skeleton } from '@/components/ui/skeleton'
import { apiFetch } from '@/lib/api'
import type { TournamentSummary } from '@/lib/home-data'
import type { LiveMatch } from '@/lib/live'
import { STALE_MS } from '@/lib/landing'
import { DEFAULT_PROFILE_SLUG, profilePath } from '@/lib/profile'
import type { Tenant } from '@/lib/public-data'
import { cn } from '@/lib/utils'

/** shortcut: varre até 20 perfis, 4 de cada vez (1 + N consultas por perfil); troque por um endpoint agregado (`GET /live/now`) quando houver mais perfis ou lentidão. */
const LIVE_SCAN_LIMIT = 20
const LIVE_CONCURRENCY = 4
const MIN_LENGTH = 2

type Hit = { id: string; publicCode: number; name: string; clubName: string | null }
type Search = { status: 'idle' } | { status: 'loading' } | { status: 'error'; message: string } | { status: 'done'; hits: Hit[]; total: number; query: string; slug: string }
type LiveLink = { slug: string; tournamentSlug: string; tournamentName: string }

/** Primeira partida ao vivo de verdade do perfil; falha de uma consulta só pula aquele torneio ou perfil. */
async function liveOf(tenant: Tenant, signal: AbortSignal): Promise<LiveLink | null> {
  let tournaments: TournamentSummary[]
  try {
    tournaments = (await apiFetch<Paginated<TournamentSummary>>('/tournaments?public=true&status=in_progress&pageSize=10', { tenant: tenant.slug, signal })).data
  } catch {
    return null
  }
  for (const t of tournaments) {
    if (signal.aborted) return null
    try {
      const matches = await apiFetch<LiveMatch[]>(`/tournaments/${t.id}/live/matches`, { tenant: tenant.slug, signal })
      if (freshLiveMatches(matches).length > 0) return { slug: tenant.slug, tournamentSlug: t.slug, tournamentName: t.name }
    } catch {
      // Atalho opcional: pula este torneio.
    }
  }
  return null
}

async function findLive(tenants: readonly Tenant[], signal: AbortSignal): Promise<LiveLink | null> {
  const result: { link: LiveLink | null } = { link: null }
  let next = 0
  const worker = async () => {
    while (!result.link && !signal.aborted) {
      const tenant = tenants[next++]
      if (!tenant) return
      const link = await liveOf(tenant, signal)
      if (link && !result.link) result.link = link
    }
  }
  await Promise.all(Array.from({ length: Math.min(LIVE_CONCURRENCY, tenants.length) }, worker))
  return result.link
}

/** Sem perfis carregados a busca usa o perfil padrão (o mesmo que a API assume sem X-Tenant). */
function pickSlug(chosen: string | null, tenants: readonly Tenant[]): string {
  if (chosen && tenants.some((t) => t.slug === chosen)) return chosen
  if (tenants.some((t) => t.slug === DEFAULT_PROFILE_SLUG)) return DEFAULT_PROFILE_SLUG
  return tenants[0]?.slug ?? DEFAULT_PROFILE_SLUG
}

function searchStatusText(search: Search): string {
  if (search.status === 'loading') return 'Buscando…'
  if (search.status === 'error') return search.message
  if (search.status !== 'done') return ''
  if (search.hits.length === 0) return 'Nenhum atleta encontrado.'
  return search.total === 1 ? '1 atleta encontrado.' : `${search.total} atletas encontrados.`
}

/** Caminho "Sou atleta" do cartão (docs/PLANO_LANDING.md, 5.2). `initialTenants` vem do servidor; sem ele o cartão busca no navegador. */
export function AthletePath({ onBack, backRef, initialTenants }: { onBack: () => void; backRef: Ref<HTMLButtonElement>; initialTenants: Tenant[] | null }) {
  const profiles = useLandingProfiles(initialTenants)
  const tenants = profiles.data ?? []
  const liveQuery = useQuery({
    queryKey: ['landing', 'live', tenants.slice(0, LIVE_SCAN_LIMIT).map((t) => t.slug)],
    queryFn: ({ signal }) => findLive(tenants.slice(0, LIVE_SCAN_LIMIT), signal),
    enabled: tenants.length > 0,
    staleTime: STALE_MS,
    retry: false,
  })
  const live = liveQuery.data ?? null

  const [chosen, setChosen] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [fieldError, setFieldError] = useState<string | null>(null)
  const [search, setSearch] = useState<Search>({ status: 'idle' })

  const slug = pickSlug(chosen, tenants)

  const runSearch = useCallback(async () => {
    const text = query.trim()
    if (text.length < MIN_LENGTH) {
      setFieldError(`Digite ao menos ${MIN_LENGTH} letras.`)
      return
    }
    setFieldError(null)
    setSearch({ status: 'loading' })
    try {
      const res = await apiFetch<Paginated<Hit>>(`/athletes/search?q=${encodeURIComponent(text)}&pageSize=6`, { tenant: slug })
      setSearch({ status: 'done', hits: res.data, total: res.pagination.total, query: text, slug })
    } catch (err) {
      setSearch({ status: 'error', message: errorText(err, 'Não foi possível buscar agora.') })
    }
  }, [query, slug])

  return (
    <div className="space-y-4">
      <h2 className="sr-only">Resultados</h2>
      <Button ref={backRef} type="button" variant="ghost" className="-ml-2 h-11 px-2 text-muted-foreground" onClick={onBack}>
        <span aria-hidden="true">←</span> voltar
      </Button>

      <form
        className="space-y-2"
        onSubmit={(e) => {
          e.preventDefault()
          void runSearch()
        }}
      >
        {tenants.length > 1 && (
          <Field label="Buscar em">
            {(props) => (
              <select {...props} value={slug} onChange={(e) => setChosen(e.target.value)} className={FIELD_CONTROL_CLASS}>
                {tenants.map((t) => (
                  <option key={t.id} value={t.slug}>
                    {t.name}
                  </option>
                ))}
              </select>
            )}
          </Field>
        )}
        <Field label="Buscar atleta ou código" error={fieldError}>
          {(props) => (
            <div className="flex gap-2">
              <input {...props} type="search" value={query} onChange={(e) => setQuery(e.target.value)} autoComplete="off" maxLength={80} className={cn(FIELD_CONTROL_CLASS, 'min-w-0 flex-1 text-base')} />
              <Button type="submit" disabled={search.status === 'loading'}>
                Buscar
              </Button>
            </div>
          )}
        </Field>
      </form>

      <div className="space-y-2">
        {/* Região viva só com texto curto; a lista fica fora dela (padrão de player-search.tsx). */}
        <p aria-live="polite" className="sr-only">
          {searchStatusText(search)}
        </p>
        {search.status === 'loading' && <Skeleton className="h-14 w-full" />}
        {search.status === 'error' && (
          <div className="space-y-2">
            <ErrorNotice>{search.message}</ErrorNotice>
            <Button type="button" variant="outline" className="w-full" onClick={() => void runSearch()}>
              Tentar de novo
            </Button>
          </div>
        )}
        {search.status === 'done' && (
          <div className="space-y-2">
            {search.hits.length === 0 ? (
              <>
                <EmptyNotice>Nenhum atleta encontrado. Confira a grafia ou tente só o sobrenome. Clubes ficam na busca do perfil.</EmptyNotice>
                <Button asChild variant="outline" size="lg" className="w-full">
                  <Link href={profilePath(search.slug) + `?q=${encodeURIComponent(search.query)}`}>Ver atletas e clubes no perfil</Link>
                </Button>
              </>
            ) : (
              <>
                <ul className={ROWS}>
                  {search.hits.map((h) => (
                    <li key={h.id} className="min-w-0">
                      <Link href={profilePath(search.slug, `/a/${h.id}`)} className={cn('flex min-h-14 items-center gap-3 px-4 py-2 font-medium', ROW_LINK)}>
                        <User className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                        <span className="min-w-0 flex-1">
                          <span className="block break-words">{h.name}</span>
                          <span className="block text-xs font-normal text-muted-foreground">
                            Código <span className="tabular-nums">{h.publicCode}</span>
                            {h.clubName && ` · ${h.clubName}`}
                          </span>
                        </span>
                        <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                      </Link>
                    </li>
                  ))}
                </ul>
                <Link href={profilePath(search.slug) + `?q=${encodeURIComponent(search.query)}`} className="inline-flex min-h-11 items-center text-sm font-semibold text-primary hover:underline">
                  Ver atletas e clubes no perfil
                </Link>
              </>
            )}
          </div>
        )}
      </div>

      {/* Espaço fixo: o atalho aparece sem empurrar nada. */}
      <div className="min-h-11">
        {live && (
          <Link href={profilePath(live.slug, `/t/${live.tournamentSlug}`)} className="inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-primary hover:underline">
            <span>
              Ao vivo agora · <span className="break-words">{live.tournamentName}</span>
            </span>{' '}
            <span aria-hidden="true">→</span>
          </Link>
        )}
      </div>

      <ProfilePicker profiles={profiles} href={profilePath} />
    </div>
  )
}
