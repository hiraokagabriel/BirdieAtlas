import { and, asc, eq, inArray, isNull, ne, or, sql } from 'drizzle-orm'
import { randomUUID } from 'crypto'
import { db } from '../db/index.js'
import { athletes, tenants } from '../db/schema.js'
import { ACCENTED_CHARS, PLAIN_CHARS } from '../domain/athlete-search.js'
import { fold } from '../domain/tournament-import.js'
import {
  matchImportCandidates,
  toPublicCandidate,
  type ImportCandidatePerson,
  type PublicImportCandidate,
} from '../domain/athlete-import.js'

// Importar atleta de outro perfil (Fase B; ver especificação, Tenant). A consulta busca candidatos de todos os
// outros perfis; o casamento (código antes de nome) e a remoção do ano ficam no domínio.

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0]

export class AthleteImportError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message)
  }
}

// shortcut: letras fora de ACCENTED_CHARS podem não casar no SQL (falso negativo); trocar por coluna normalizada se aparecer caso real
const foldSql = sql`trim(regexp_replace(translate(lower(${athletes.name}), ${ACCENTED_CHARS}, ${PLAIN_CHARS}), '[^a-z0-9]+', ' ', 'g'))`

const IMPORT_CANDIDATES_QUERY_LIMIT = 1000

/** Candidatos de outros perfis por pessoa, alinhados a `people`. Uma consulta; nunca devolve o ano. */
export async function findImportCandidates(
  tenantId: string,
  people: ImportCandidatePerson[],
): Promise<PublicImportCandidate[][]> {
  const codes = [...new Set(people.flatMap((p) => (p.code === undefined ? [] : [p.code])))]
  const named = people.filter((p): p is ImportCandidatePerson & { name: string; birthYear: number } =>
    p.name !== undefined && p.birthYear != null,
  )
  const years = [...new Set(named.map((p) => p.birthYear))]
  const keys = [...new Set(named.map((p) => fold(p.name)))]

  const matchers = [
    ...(codes.length ? [inArray(athletes.publicCode, codes)] : []),
    ...(years.length && keys.length ? [and(inArray(athletes.birthYear, years), inArray(foldSql, keys))] : []),
  ]
  if (matchers.length === 0) return people.map(() => [])

  const rows = await db
    .select({
      id: athletes.id,
      publicCode: athletes.publicCode,
      name: athletes.name,
      gender: athletes.gender,
      nationality: athletes.nationality,
      photoUrl: athletes.photoUrl,
      birthYear: athletes.birthYear,
      tenantName: tenants.name,
      tenantSlug: tenants.slug,
    })
    .from(athletes)
    .innerJoin(tenants, eq(tenants.id, athletes.tenantId))
    .where(
      and(
        ne(athletes.tenantId, tenantId),
        isNull(athletes.deletedAt),
        eq(athletes.guest, false),
        or(...matchers),
        // Código já ativo no perfil da requisição: não é candidato.
        sql`not exists (select 1 from athletes a2 where a2.tenant_id = ${tenantId} and a2.public_code = ${athletes.publicCode} and a2.deleted_at is null)`,
      ),
    )
    .orderBy(asc(athletes.createdAt), asc(athletes.id))
    .limit(IMPORT_CANDIDATES_QUERY_LIMIT)

  return matchImportCandidates(people, rows).map((list) => list.map(toPublicCandidate))
}

/**
 * Cria no perfil uma cópia do atleta de outro perfil: código, nome, gênero, nacionalidade e foto da origem; o ano é o
 * digitado (nunca o da origem); sem afiliação. Chamar dentro de transação.
 */
export async function importAthleteFromProfile(
  tx: Tx,
  tenantId: string,
  { sourceAthleteId, birthYear }: { sourceAthleteId: string; birthYear: number | null },
) {
  const [source] = await tx
    .select({
      id: athletes.id,
      tenantId: athletes.tenantId,
      publicCode: athletes.publicCode,
      name: athletes.name,
      gender: athletes.gender,
      nationality: athletes.nationality,
      photoUrl: athletes.photoUrl,
      guest: athletes.guest,
    })
    .from(athletes)
    .where(and(eq(athletes.id, sourceAthleteId), isNull(athletes.deletedAt)))
  if (!source || source.guest) {
    throw new AthleteImportError(404, 'SOURCE_ATHLETE_NOT_FOUND', 'Atleta de origem não encontrado.')
  }

  // Serializa importações do mesmo código no mesmo perfil: a segunda vê a primeira e responde 409 do contrato.
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`athlete-import:${tenantId}:${source.publicCode}`}))`)
  const [active] = await tx
    .select({ id: athletes.id })
    .from(athletes)
    .where(and(eq(athletes.tenantId, tenantId), eq(athletes.publicCode, source.publicCode), isNull(athletes.deletedAt)))
    .limit(1)
  if (active) {
    throw new AthleteImportError(409, 'ATHLETE_ALREADY_IN_PROFILE', 'Este atleta já está neste perfil.', { athleteId: active.id })
  }

  const [row] = await tx
    .insert(athletes)
    .values({
      id: randomUUID(),
      tenantId,
      publicCode: source.publicCode,
      name: source.name,
      gender: source.gender,
      nationality: source.nationality,
      photoUrl: source.photoUrl,
      birthYear,
      importedFromAthleteId: source.id,
      importedFromTenantId: source.tenantId,
      active: true,
      guest: false,
    })
    .returning()
  return row!
}
