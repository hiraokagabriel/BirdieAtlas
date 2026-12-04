import { gendersForDiscipline } from './guest-list.js'

type Gender = 'M' | 'F'

/**
 * Quem destoa do gênero da categoria: `[atleta, parceiro]`. Simples e dupla do mesmo sexo marcam quem tem outro
 * gênero; na mista (qualquer ordem) só marca os dois se forem do mesmo sexo. Disciplina desconhecida não marca.
 */
export function genderMismatches(discipline: string, gender1: Gender, gender2: Gender | null): [boolean, boolean] {
  let expected: Gender[]
  try { expected = gendersForDiscipline(discipline) } catch { return [false, false] }
  if (discipline === 'XD') {
    const same = gender2 !== null && gender1 === gender2
    return [same, same]
  }
  return [gender1 !== expected[0], gender2 !== null && gender2 !== expected[1]]
}
