// Regra de qual tenant vale para uma requisição (ver especificação, Tenant). O hook em middleware/tenant-scope.ts
// resolve slugs e donos no banco; aqui só a decisão, pura.

export type ResourceKind =
  | 'athlete' | 'club' | 'pair' | 'affiliation' | 'tournament' | 'category'
  | 'draw' | 'match' | 'registration' | 'ranking' | 'pointRule'

export interface ResourceRef {
  kind: ResourceKind
  id: string
}

const NAMED_PARAMS: Record<string, ResourceKind> = {
  tournamentId: 'tournament',
  categoryId: 'category',
  drawId: 'draw',
  matchId: 'match',
  registrationId: 'registration',
  rankingId: 'ranking',
  ruleId: 'pointRule',
  athleteId: 'athlete',
  opponentId: 'athlete',
}

/** `:id` é do recurso do primeiro segmento da rota. */
const ID_BY_FIRST_SEGMENT: Record<string, ResourceKind> = {
  athletes: 'athlete',
  clubs: 'club',
  pairs: 'pair',
  affiliations: 'affiliation',
  tournaments: 'tournament',
}

/** Parâmetros que não identificam recurso com dono (o slug é resolvido no handler, dentro do tenant). */
// linkId: vínculo tem dois donos; o handler filtra por pai ou filho.
const IGNORED_PARAMS = new Set(['slug', 'clubSlug', 'linkId', 'snapshotId', 'imageId'])

/** Rotas sem tenant: o próprio diretório de tenants, saúde, sessões e o modo de desenvolvimento. */
export function isGlobalRoute(routeUrl: string): boolean {
  return /^\/(tenants|health|admin|dev)(\/|$)/.test(routeUrl)
}

/** Recursos com dono no caminho da rota, na ordem. Parâmetro desconhecido lança: rota nova precisa declarar o dono. */
export function pathResourceRefs(routeUrl: string, params: Record<string, string>): ResourceRef[] {
  if (isGlobalRoute(routeUrl)) return []
  const firstSegment = routeUrl.split('/')[1] ?? ''
  const refs: ResourceRef[] = []
  for (const [, name] of routeUrl.matchAll(/:([A-Za-z]+)/g)) {
    if (!name || IGNORED_PARAMS.has(name)) continue
    const kind = name === 'id' ? ID_BY_FIRST_SEGMENT[firstSegment] : NAMED_PARAMS[name]
    if (!kind) throw new Error(`Parâmetro de rota sem dono conhecido: ${routeUrl} (:${name}).`)
    const id = params[name]
    if (id !== undefined) refs.push({ kind, id })
  }
  return refs
}

export type TenantDecision = { ok: true; tenantId: string } | { ok: false; code: 'TENANT_MISMATCH' }

export function decideRequestTenant(input: {
  headerTenantId: string | null
  ownerTenantIds: string[]
  defaultTenantId: string
  method?: string
}): TenantDecision {
  const tenantId = input.headerTenantId ?? input.ownerTenantIds[0] ?? input.defaultTenantId
  return input.ownerTenantIds.every((owner) => isTenantVisible(tenantId, owner, input.method ?? 'GET'))
    ? { ok: true, tenantId }
    : { ok: false, code: 'TENANT_MISMATCH' }
}

/** Fase C: continua só o próprio tenant; o pai lê filhos por consultas explícitas (lista de torneios, ranking). */
export function isTenantVisible(requestTenantId: string, ownerTenantId: string, _method: string): boolean {
  return requestTenantId === ownerTenantId
}
