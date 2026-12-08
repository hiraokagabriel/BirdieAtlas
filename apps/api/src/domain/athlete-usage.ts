import { z } from 'zod'

// Uso de um atleta no sistema: decide se ele pode ser excluído. Funções puras, testadas em athlete-usage.test.ts.

export interface AthleteUsage {
  /** Inscrições ativas (não recusadas), em simples ou em dupla. */
  registrations: { tournament: string; category: string; status: string }[]
  /** Linhas de ranking em que o atleta aparece. */
  rankingEntries: number
}

export const EMPTY_USAGE: AthleteUsage = { registrations: [], rankingEntries: 0 }

const SHOWN = 3

/** Por que o atleta não pode ser excluído; `null` quando está livre. */
export function deleteBlocker(usage: AthleteUsage): string | null {
  const parts: string[] = []
  const n = usage.registrations.length
  if (n > 0) {
    const names = usage.registrations.slice(0, SHOWN).map((r) => `${r.tournament} — ${r.category}`).join('; ')
    parts.push(`inscrito em ${n} categoria${n > 1 ? 's' : ''} (${names}${n > SHOWN ? `; e mais ${n - SHOWN}` : ''})`)
  }
  if (usage.rankingEntries > 0) parts.push(`presente em ${usage.rankingEntries} ranking${usage.rankingEntries > 1 ? 's' : ''}`)
  if (parts.length === 0) return null
  return `Não dá para excluir: ${parts.join(' e ')}. Remova as inscrições ou desative o atleta.`
}

export const bulkAthletesBodySchema = z.object({
  ids: z.array(z.string().min(1)).min(1).max(100),
  action: z.enum(['activate', 'deactivate', 'delete']),
})
export type BulkAthletesBody = z.infer<typeof bulkAthletesBodySchema>
