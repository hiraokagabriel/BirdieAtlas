import { cache } from 'react'
import { unstable_rethrow } from 'next/navigation'
import type { Paginated } from '@birdie-atlas/types'
import { ApiError, PUBLIC_REVALIDATE_S, apiFetch } from '@/lib/api'
import type { Loaded, TournamentSummary } from '@/lib/home-data'
import type { LiveMatch } from '@/lib/live'

// Leituras públicas do portal. Todas rodam no servidor e devolvem `{ ok: false }` em vez de lançar,
// para cada bloco da home falhar sozinho sem derrubar a página.

async function safe<T>(run: () => Promise<T>): Promise<Loaded<T>> {
  try {
    return { ok: true, data: await run() }
  } catch (err) {
    unstable_rethrow(err)
    return { ok: false }
  }
}

/**
 * Torneios da home, uma vez por requisição, para "próximos", "recentes" e "ao vivo". Cada situação vem da sua própria
 * consulta (100 é o máximo por página): os próximos, do mais antigo para o mais novo (em andamento também do mais novo), e os encerrados, do mais novo
 * para o mais antigo. Assim uma pilha de torneios recentes não empurra para fora um que ainda está em andamento.
 */
export const loadTournaments = cache((tenant: string) =>
  safe(async () => {
    const list = (status: string, sort: 'asc' | 'desc') =>
      apiFetch<Paginated<TournamentSummary>>(`/tournaments?public=true&children=true&pageSize=100&status=${status}&sort=${sort}`, { tenant, revalidate: PUBLIC_REVALIDATE_S })
    const pages = await Promise.all([
      list('in_progress', 'desc'), list('in_progress', 'asc'), list('registration_open', 'asc'), list('registration_closed', 'asc'), list('completed', 'desc'),
    ])
    // Em andamento vem dos dois lados (mais antigos para "próximos", mais novos para "ao vivo"): sem repetir, os mais novos primeiro
    // ("ao vivo" usa a ordem da lista).
    return [...new Map(pages.flatMap((page) => page.data).map((t) => [t.id, t])).values()]
  }),
)

/**
 * Partidas em quadra de um torneio (a home não usa o stream). Com `revalidate`, a resposta vem do cache da Vercel e é
 * renovada em segundo plano: a home não espera a API acordar. Sem ele, sempre a do momento.
 */
export const loadLiveMatches = cache((tenant: string, tournamentId: string, revalidate?: number) =>
  safe(() => apiFetch<LiveMatch[]>(`/tournaments/${tournamentId}/live/matches`, { tenant, ...(revalidate !== undefined && { revalidate }) })),
)

export interface PublicClub {
  id: string
  name: string
  slug: string
  city: string | null
  state: string | null
}

export const loadClubs = cache((tenant: string) =>
  safe(async () => (await apiFetch<Paginated<PublicClub>>('/clubs?pageSize=100', { tenant, revalidate: PUBLIC_REVALIDATE_S })).data),
)

export interface AthleteSearchHit {
  id: string
  publicCode: number
  name: string
  clubName: string | null
  clubSlug: string | null
}

/** Busca pública por nome (mín. 2 caracteres); a API devolve só campos públicos. */
export const loadAthleteSearch = cache((tenant: string, query: string, limit: number) =>
  safe(
    async () =>
      (await apiFetch<Paginated<AthleteSearchHit>>(`/athletes/search?q=${encodeURIComponent(query)}&pageSize=${limit}`, { tenant, revalidate: PUBLIC_REVALIDATE_S })).data,
  ),
)

interface TenantDto {
  id: string
  name: string
  slug: string
}

interface RankingDto {
  id: string
  name: string
  discipline: string
  year: number
}

interface EntryDto {
  id: string
  position: number
  totalPoints: number
  athleteId: string
  athlete2Id: string | null
  athlete: { id: string; name: string; tenantSlug?: string; tenantName?: string } | null
  athlete2: { id: string; name: string; tenantSlug?: string; tenantName?: string } | null
}

export interface BoardEntry {
  id: string
  position: number
  totalPoints: number
  athleteId: string
  athleteName: string
  athlete2Id: string | null
  athlete2Name: string | null
  /** Perfil de origem do atleta (filho do perfil pai); ausente em API antiga. */
  athleteTenantSlug: string | null
  athleteTenantName: string | null
  athlete2TenantSlug: string | null
  athlete2TenantName: string | null
}

export interface RankingBoard {
  id: string
  name: string
  discipline: string
  year: number
  tenantSlug: string
  tenantName: string
  /** `null` quando só as entradas deste ranking falharam. */
  entries: BoardEntry[] | null
}

function toBoardEntry(e: EntryDto): BoardEntry {
  return {
    id: e.id,
    position: e.position,
    totalPoints: e.totalPoints,
    athleteId: e.athleteId,
    athleteName: e.athlete?.name ?? '—',
    athlete2Id: e.athlete2Id,
    athlete2Name: e.athlete2?.name ?? null,
    athleteTenantSlug: e.athlete?.tenantSlug ?? null,
    athleteTenantName: e.athlete?.tenantName ?? null,
    athlete2TenantSlug: e.athlete2?.tenantSlug ?? null,
    athlete2TenantName: e.athlete2?.tenantName ?? null,
  }
}

async function loadBoardsUncached(tenantSlug: string, pageSize: number): Promise<RankingBoard[]> {
  const tenants = [await apiFetch<TenantDto>(`/tenants/by-slug/${encodeURIComponent(tenantSlug)}`, { revalidate: PUBLIC_REVALIDATE_S })]
  const perTenant = await Promise.all(
    tenants.map(async (tenant) => {
      // Com tenantSlug a API devolve só rankings ativos e públicos.
      const rankings = (
        await apiFetch<Paginated<RankingDto>>(`/rankings?tenantSlug=${encodeURIComponent(tenant.slug)}&pageSize=100`, { tenant: tenant.slug, revalidate: PUBLIC_REVALIDATE_S })
      ).data
      return Promise.all(
        rankings.map(async (ranking): Promise<RankingBoard> => {
          const base = {
            id: ranking.id,
            name: ranking.name,
            discipline: ranking.discipline,
            year: ranking.year,
            tenantSlug: tenant.slug,
            tenantName: tenant.name,
          }
          try {
            const res = await apiFetch<Paginated<EntryDto>>(`/rankings/${ranking.id}/entries?page=1&pageSize=${pageSize}`, { tenant: tenant.slug, revalidate: PUBLIC_REVALIDATE_S })
            return { ...base, entries: res.data.map(toBoardEntry) }
          } catch (err) {
            unstable_rethrow(err)
            return { ...base, entries: null }
          }
        }),
      )
    }),
  )
  return perTenant.flat()
}

/** Rankings públicos e ativos do perfil, cada um com as primeiras `pageSize` posições. */
export const loadRankingBoards = cache((tenantSlug: string, pageSize: number) => safe(() => loadBoardsUncached(tenantSlug, pageSize)))

export type Tenant = TenantDto & { type: 'confederation' | 'federation' | 'club' | 'private' }

export const TYPE_LABEL: Record<Tenant['type'], string> = {
  confederation: 'Confederação',
  federation: 'Federação',
  club: 'Clube',
  private: 'Privado',
}

/** Perfis publicados (até 100), em cache por alguns segundos: a raiz usa na lista e no cartão da landing. */
export const loadTenantList = cache(() => safe(async () => (await apiFetch<Paginated<Tenant>>('/tenants?pageSize=100', { revalidate: PUBLIC_REVALIDATE_S })).data))

/** Perfil por slug; `null` quando não existe (404). Qualquer outra falha sobe para o error boundary. */
export const loadTenant = cache(async (slug: string): Promise<Tenant | null> => {
  try {
    // Está no layout de toda página pública: sem cache, cada página esperaria a API (e ela, acordar) antes de mostrar qualquer coisa.
    return await apiFetch<Tenant>(`/tenants/by-slug/${encodeURIComponent(slug)}`, { revalidate: PUBLIC_REVALIDATE_S })
  } catch (err) {
    if (err instanceof ApiError && (err.status === 404 || err.status === 400)) return null
    throw err
  }
})
