import { inArray, sql } from 'drizzle-orm'
import type { db } from '../db/index.js'
import { athletes } from '../db/schema.js'
import { candidateCodes, pickFreeCodes } from '../domain/athlete-code.js'

// Chave do advisory lock que serializa a alocação de códigos públicos. Constante própria; divide o espaço int4 com as
// chaves `hashtext(...)` dos avulsos e das categorias: colisão é improvável e só serializaria mais.
const ATHLETE_CODE_LOCK_KEY = 720_100_001

export type CodeExecutor = Pick<typeof db, 'select' | 'execute'>

/**
 * `count` códigos públicos livres, reservados sob o lock da transação. Chamar dentro da transação que grava
 * os atletas: o lock segura a alocação até o commit. Códigos de atletas excluídos também contam como ocupados.
 * Cópias importadas de outro perfil (Fase B) repetem um código já existente, então contam na consulta, mas o banco
 * garante unicidade só entre originais (`athletes_public_code_origin_unique`); a única por perfil é `athletes_tenant_public_code_unique`.
 */
export async function allocateAthleteCodes(tx: CodeExecutor, count: number): Promise<number[]> {
  if (count === 0) return []
  await tx.execute(sql`select pg_advisory_xact_lock(${ATHLETE_CODE_LOCK_KEY})`)

  const got: number[] = []
  while (got.length < count) {
    const candidates = candidateCodes((count - got.length) * 2)
    const rows = await tx.select({ code: athletes.publicCode }).from(athletes).where(inArray(athletes.publicCode, candidates))
    const taken = new Set([...rows.map((r) => r.code), ...got])
    got.push(...pickFreeCodes(candidates, taken, count - got.length))
  }
  return got
}
