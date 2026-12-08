// Filtros e ações em lote da gestão de atletas. Funções puras, testadas em athlete-admin.test.ts.

export type StatusFilter = 'all' | 'active' | 'inactive'
export type SortKey = 'name' | 'recent'

export interface AthleteFilters {
  page: number
  search: string
  gender: 'all' | 'M' | 'F'
  status: StatusFilter
  /** Id do clube, `none` (sem clube) ou vazio (todos). */
  clubId: string
  /** Só quem não tem ano de nascimento. */
  missingBirthYear: boolean
  sort: SortKey
  /** Lixeira: só os excluídos. */
  deleted: boolean
}

export const DEFAULT_FILTERS: AthleteFilters = {
  page: 1, search: '', gender: 'all', status: 'all', clubId: '', missingBirthYear: false, sort: 'name', deleted: false,
}

/** Querystring de `GET /athletes` para os filtros. */
export function athletesQuery(f: AthleteFilters): URLSearchParams {
  const params = new URLSearchParams({ page: String(f.page), pageSize: '25' })
  if (f.search.trim()) params.set('search', f.search.trim())
  if (f.gender !== 'all') params.set('gender', f.gender)
  if (f.status !== 'all') params.set('active', f.status === 'active' ? 'true' : 'false')
  if (f.clubId) params.set('clubId', f.clubId)
  if (f.missingBirthYear) params.set('missing', 'birthYear')
  if (f.sort !== 'name') params.set('sort', f.sort)
  if (f.deleted) params.set('deleted', 'true')
  return params
}

/** Quantos filtros além da busca estão ligados (para o botão "Limpar filtros"). */
export function activeFilterCount(f: AthleteFilters): number {
  return [f.gender !== 'all', f.status !== 'all', f.clubId !== '', f.missingBirthYear, f.sort !== 'name'].filter(Boolean).length
}

export type BulkAction = 'activate' | 'deactivate' | 'delete'
export interface BulkResult {
  done: string[]
  failed: { id: string; name: string | null; code: string; error: string }[]
}

const VERB: Record<BulkAction, [string, string]> = {
  activate: ['ativado', 'ativados'],
  deactivate: ['desativado', 'desativados'],
  delete: ['excluído', 'excluídos'],
}

/** Resumo do lote para a faixa de resultado. */
export function bulkSummary(action: BulkAction, result: BulkResult): string {
  const [one, many] = VERB[action]
  const n = result.done.length
  const ok = n === 0 ? 'Nenhum atleta alterado' : `${n} atleta${n > 1 ? 's' : ''} ${n > 1 ? many : one}`
  const f = result.failed.length
  return f === 0 ? `${ok}.` : `${ok}; ${f} não ${f > 1 ? 'puderam' : 'pôde'} ser alterado${f > 1 ? 's' : ''}.`
}
