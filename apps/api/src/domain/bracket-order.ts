// Ordem de divulgação das categorias (todas as chaves do torneio): disciplina na ordem SM, SF, DM, DF, DX e,
// dentro dela, a ordem definida pelo admin (`sortOrder`) e depois o nome com números em ordem natural ("Sub 9" antes de "Sub 11").
import { disciplineEnum } from '../db/schema.js'

const DISCIPLINE_ORDER: readonly string[] = disciplineEnum.enumValues

type Sortable = { discipline: string; name: string; sortOrder?: number }

export function compareCategoriesForPublication(a: Sortable, b: Sortable): number {
  return DISCIPLINE_ORDER.indexOf(a.discipline) - DISCIPLINE_ORDER.indexOf(b.discipline)
    || (a.sortOrder ?? 0) - (b.sortOrder ?? 0)
    || a.name.localeCompare(b.name, 'pt-BR', { numeric: true, sensitivity: 'base' })
}

/** A nova ordem do torneio cita cada categoria ativa exatamente uma vez (nem falta, nem sobra, nem repete). */
export function isCompleteCategoryOrder(activeIds: readonly string[], requested: readonly string[]): boolean {
  const active = new Set(activeIds)
  return requested.length === active.size && new Set(requested).size === requested.length && requested.every((id) => active.has(id))
}
