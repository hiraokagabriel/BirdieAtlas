import { and, eq } from 'drizzle-orm'
import { db } from '../db/index.js'
import { tenantLinks } from '../db/schema.js'

// Vínculos aceitos (Fase C): quem o perfil lê como filho (pai) ou como pai (filho).

export async function acceptedChildTenantIds(parentTenantId: string): Promise<string[]> {
  const rows = await db
    .select({ id: tenantLinks.childTenantId })
    .from(tenantLinks)
    .where(and(eq(tenantLinks.parentTenantId, parentTenantId), eq(tenantLinks.status, 'accepted')))
  return rows.map((row) => row.id)
}

export async function acceptedParentTenantIds(childTenantId: string): Promise<string[]> {
  const rows = await db
    .select({ id: tenantLinks.parentTenantId })
    .from(tenantLinks)
    .where(and(eq(tenantLinks.childTenantId, childTenantId), eq(tenantLinks.status, 'accepted')))
  return rows.map((row) => row.id)
}
