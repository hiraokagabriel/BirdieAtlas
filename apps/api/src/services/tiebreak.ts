import { and, eq, isNull } from 'drizzle-orm'
import type { TiebreakRule } from '@birdie-atlas/validators'
import { draws, tournamentCategories } from '../db/schema.js'
import { fillGroupSlots, planTiebreakReseed } from './knockout-slots.js'
import { cascadeReset, type Executor } from './match-result.js'

export interface TiebreakCategoryResult {
  categoryId: string
  name: string
  /** `applied`: critério gravado. `blocked`: eliminatória já jogada com vaga que mudaria; nada foi alterado. */
  status: 'applied' | 'unchanged' | 'blocked'
  /** Vagas da eliminatória que foram ressorteadas. */
  reseeded: number
  reason?: string
}

/**
 * Troca o critério de desempate de uma categoria de todos contra todos ou de grupos + eliminatória e ressorteia a
 * eliminatória (vagas vindas dos grupos) com a nova classificação. Se alguma vaga que mudaria já está numa partida
 * jogada ou em andamento, não mexe em nada nessa categoria. Roda na transação do chamador.
 */
export async function applyTiebreak(tx: Executor, categoryId: string, tiebreak: TiebreakRule): Promise<TiebreakCategoryResult> {
  const [cat] = await tx.select().from(tournamentCategories)
    .where(and(eq(tournamentCategories.id, categoryId), isNull(tournamentCategories.deletedAt))).for('update')
  if (!cat) throw new Error('Categoria não encontrada.')
  const base = { categoryId, name: cat.name }
  const current = cat.drawConfig?.tiebreak ?? 'bwf'
  if (current === tiebreak) return { ...base, status: 'unchanged', reseeded: 0 }

  const [draw] = cat.drawType === 'group_then_elimination'
    ? await tx.select({ id: draws.id }).from(draws).where(eq(draws.categoryId, categoryId))
    : []
  const plan = draw ? await planTiebreakReseed(tx, draw.id, tiebreak) : { changes: [], groupKeys: [] }
  const played = plan.changes.filter((c) => c.status !== 'pending')
  if (played.length) {
    return { ...base, status: 'blocked', reseeded: 0, reason: 'A eliminatória já tem jogo em andamento ou concluído com vaga que mudaria. Corrija os resultados antes.' }
  }

  await tx.update(tournamentCategories)
    .set({ drawConfig: { ...(cat.drawConfig ?? {}), tiebreak }, updatedAt: new Date() })
    .where(eq(tournamentCategories.id, categoryId))
  if (draw && plan.changes.length) {
    for (const change of plan.changes) await cascadeReset(tx, change.matchId, change.registrationId, [], [])
    for (const key of plan.groupKeys) await fillGroupSlots(tx, draw.id, key)
  }
  return { ...base, status: 'applied', reseeded: plan.changes.length }
}

