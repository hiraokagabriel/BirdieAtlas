import { z } from 'zod'
import { isAthleteCode } from '@birdie-atlas/validators'
import { optionalBirthYearSchema } from './birth-year.js'
import { fold } from './tournament-import.js'

// Importar atleta de outro perfil (Fase B; ver especificação, Tenant). Sugestão pelo código exato, ou pelo nome
// normalizado (o mesmo `fold` do pareamento de avulsos) com o mesmo ano conhecido dos dois lados.

export const IMPORT_CANDIDATES_MAX_PEOPLE = 200
export const IMPORT_CANDIDATES_PER_PERSON = 5

const personSchema = z
  .object({
    name: z.string().trim().min(2).max(80).optional(),
    birthYear: optionalBirthYearSchema(),
    code: z
      .string()
      .refine(isAthleteCode, 'Código de atleta inválido.')
      .transform(Number)
      .optional(),
  })
  .refine((p) => p.code !== undefined || (p.name !== undefined && p.birthYear !== null && p.birthYear !== undefined), {
    message: 'Informe o código, ou o nome e o ano de nascimento.',
  })

export const importCandidatesBodySchema = z.object({
  people: z
    .array(personSchema)
    .min(1)
    .max(IMPORT_CANDIDATES_MAX_PEOPLE)
    // O mesmo nome com vários anos num lote serviria de oráculo do ano de alguém de outro perfil.
    .refine((people) => {
      const years = new Map<string, number>()
      for (const p of people) {
        if (!p.name || p.birthYear == null) continue
        const key = fold(p.name)
        const seen = years.get(key)
        if (seen !== undefined && seen !== p.birthYear) return false
        years.set(key, p.birthYear)
      }
      return true
    }, 'O mesmo nome aparece com anos de nascimento diferentes.'),
})

export const importFromProfileBodySchema = z.object({
  sourceAthleteId: z.string().trim().min(1),
  birthYear: optionalBirthYearSchema(),
})

export interface ImportCandidatePerson {
  name?: string
  birthYear?: number | null
  code?: number
}

export interface ImportCandidateRow {
  id: string
  publicCode: number
  name: string
  gender: 'M' | 'F'
  nationality: string | null
  photoUrl: string | null
  birthYear: number | null
  tenantName: string
  tenantSlug: string
}

export type PublicImportCandidate = Omit<ImportCandidateRow, 'birthYear'>

/** Candidatos por pessoa, alinhados ao índice: código antes de nome, um por código (a primeira linha), até 5. */
export function matchImportCandidates(people: ImportCandidatePerson[], rows: ImportCandidateRow[]): ImportCandidateRow[][] {
  const keyed = rows.map((row) => ({ row, key: fold(row.name) }))
  return people.map((person) => {
    const byCode = person.code === undefined ? [] : rows.filter((r) => r.publicCode === person.code)
    const key = person.name ? fold(person.name) : ''
    const byName =
      key && person.birthYear != null
        ? keyed.filter(({ row, key: k }) => k === key && row.birthYear === person.birthYear).map(({ row }) => row)
        : []
    const seen = new Set<number>()
    const out: ImportCandidateRow[] = []
    for (const row of [...byCode, ...byName]) {
      if (seen.has(row.publicCode)) continue
      seen.add(row.publicCode)
      out.push(row)
      if (out.length === IMPORT_CANDIDATES_PER_PERSON) break
    }
    return out
  })
}

/** O ano de nascimento é dado pessoal: nunca sai para outro perfil. */
export function toPublicCandidate({ birthYear: _birthYear, ...rest }: ImportCandidateRow): PublicImportCandidate {
  return rest
}
