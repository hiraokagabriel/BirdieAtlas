import type { FastifyReply, FastifyRequest } from 'fastify'
import { decideRequestTenant, isGlobalRoute, pathResourceRefs, type ResourceRef } from '../domain/tenant-scope.js'
import { TenantConfigError, type TenantDirectory, type TenantRecord } from '../tenant.js'

// ---------------------------------------------------------------------------
// Tenant por requisição (ver especificação, Tenant).
//
// - `X-Tenant: <slug>` escolhe o perfil; slug desconhecido dá 404 TENANT_NOT_FOUND.
// - Recurso com dono no caminho (`:id`, `:tournamentId`…): o dono tem de ser o perfil da requisição, senão 404
//   TENANT_MISMATCH. Sem cabeçalho, o perfil vira o dono (SSE e links de CSV não mandam cabeçalho).
// - Sem cabeçalho e sem recurso: o perfil padrão (DEFAULT_TENANT_SLUG).
// - Rotas globais (/tenants, /admin, /dev, /health) não checam dono, mas recebem o perfil da requisição.
// ---------------------------------------------------------------------------

export interface RequestTenant {
  id: string
  slug: string
  pinHash: string | null
}

declare module 'fastify' {
  interface FastifyRequest {
    tenant?: RequestTenant
  }
}

export interface TenantScopeDeps {
  directory: Pick<TenantDirectory, 'bySlug' | 'byId' | 'defaultTenant'>
  owners: (refs: ResourceRef[]) => Promise<string[]>
}

function headerSlug(value: string | string[] | undefined): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null
}

/** Hook `onRequest`: roda antes do adminGuardHook (o guard lê `request.tenant`). */
export function tenantScopeHook({ directory, owners }: TenantScopeDeps) {
  return async function tenantScope(request: FastifyRequest, reply: FastifyReply): Promise<void> {
    const routeUrl = request.routeOptions.url
    if (request.method === 'OPTIONS' || routeUrl === undefined) return
    // Saúde e modo de desenvolvimento não usam perfil e não podem tocar o banco: o E2E sonda /dev/admin-mode antes de
    // o banco existir.
    if (/^\/(health|dev)(\/|$)/.test(routeUrl)) return

    const slug = headerSlug(request.headers['x-tenant'])
    const headerTenant = slug === null ? null : await directory.bySlug(slug)
    if (slug !== null && headerTenant === null) {
      return reply.status(404).send({ error: 'Perfil não encontrado.', code: 'TENANT_NOT_FOUND' })
    }

    if (isGlobalRoute(routeUrl)) {
      const tenant = headerTenant ?? (await directory.defaultTenant())
      if (tenant) request.tenant = tenant
      return
    }

    const ownerIds = await owners(pathResourceRefs(routeUrl, request.params as Record<string, string>))
    const fallbackId = headerTenant?.id ?? ownerIds[0] ?? (await directory.defaultTenant())?.id
    // Sem perfil nenhum configurado: o handler reporta TENANT_NOT_CONFIGURED ao pedir requestTenant.
    if (fallbackId === undefined) return

    const decision = decideRequestTenant({
      headerTenantId: headerTenant?.id ?? null,
      ownerTenantIds: ownerIds,
      defaultTenantId: fallbackId,
      method: request.method,
    })
    if (!decision.ok) {
      return reply.status(404).send({ error: 'Este recurso é de outro perfil.', code: 'TENANT_MISMATCH' })
    }

    const tenant: TenantRecord | null = headerTenant?.id === decision.tenantId ? headerTenant : await directory.byId(decision.tenantId)
    if (tenant) request.tenant = tenant
  }
}

/** Perfil da requisição. Lança se a API não tem perfil (zero ou mais de um, sem DEFAULT_TENANT_SLUG). */
export function requestTenant(request: FastifyRequest): RequestTenant {
  if (!request.tenant) throw new TenantConfigError('Defina DEFAULT_TENANT_SLUG: há zero ou mais de um tenant cadastrado.')
  return request.tenant
}

export function requestTenantId(request: FastifyRequest): string {
  return requestTenant(request).id
}
