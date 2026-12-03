import { describe, expect, it } from 'vitest'
import { genderMismatches } from './gender-mismatch.js'

describe('genderMismatches', () => {
  it('simples: marca o atleta de gênero diferente do da disciplina', () => {
    expect(genderMismatches('MS', 'M', null)).toEqual([false, false])
    expect(genderMismatches('MS', 'F', null)).toEqual([true, false])
    expect(genderMismatches('WS', 'M', null)).toEqual([true, false])
  })

  it('dupla do mesmo sexo: marca só quem destoa', () => {
    expect(genderMismatches('WD', 'F', 'M')).toEqual([false, true])
    expect(genderMismatches('MD', 'M', 'M')).toEqual([false, false])
  })

  it('mista: ok com um de cada, marca os dois quando são do mesmo sexo, em qualquer ordem', () => {
    expect(genderMismatches('XD', 'F', 'M')).toEqual([false, false])
    expect(genderMismatches('XD', 'M', 'F')).toEqual([false, false])
    expect(genderMismatches('XD', 'M', 'M')).toEqual([true, true])
  })

  it('disciplina desconhecida não marca ninguém', () => {
    expect(genderMismatches('??', 'M', null)).toEqual([false, false])
  })
})
