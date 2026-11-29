import { eq } from 'drizzle-orm'
import { db } from './db/index.js'
import { tenants } from './db/schema.js'

// Diretório de perfis (tenants): resolve slug e id, e o perfil padrão do X-Tenant ausente.
// O hash do PIN fica aqui (só a sessão de admin o lê); quem responde ao público usa publicTenantColumns.

export interface TenantRecord {
  id: string
  slug: string
  pinHash: string | null
}

export class TenantConfigError extends Error {
  readonly statusCode = 500
  readonly code = 'TENANT_NOT_CONFIGURED'
}

const columns = { id: tenants.id, slug: tenants.slug, pinHash: tenants.adminPinHash }

// Sem cache: uma consulta por índice. Cache guardaria o hash do PIN antigo depois da troca (corrida com a
// invalidação) e ids velhos quando o banco é recriado com a API no ar (E2E).
export class TenantDirectory {
  async bySlug(slug: string): Promise<TenantRecord | null> {
    const [row] = await db.select(columns).from(tenants).where(eq(tenants.slug, slug))
    return row ?? null
  }

  async byId(id: string): Promise<TenantRecord | null> {
    const [row] = await db.select(columns).from(tenants).where(eq(tenants.id, id))
    return row ?? null
  }

  /**
   * Com DEFAULT_TENANT_SLUG, esse perfil; sem a variável, o único perfil cadastrado (zero ou mais de um: null).
   */
  async defaultTenant(): Promise<TenantRecord | null> {
    const slug = process.env['DEFAULT_TENANT_SLUG']
    const rows = slug
      ? await db.select(columns).from(tenants).where(eq(tenants.slug, slug)).limit(1)
      : await db.select(columns).from(tenants).limit(2)
    return rows.length === 1 ? rows[0]! : null
  }
}

export const tenantDirectory = new TenantDirectory()
