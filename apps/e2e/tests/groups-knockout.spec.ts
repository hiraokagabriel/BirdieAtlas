import { expect, test } from '@playwright/test'
import { PROFILE_PATH } from '../support/env.js'
import { api, apiCall } from '../support/api.js'
import { stripKnockout } from '../support/legacy-draw.js'
import { expectNoViolations } from '../support/axe.js'
import { settle, THEMES, useTheme } from '../support/wcag-page.js'
import {
  createAthletes,
  createCategory,
  createTournament,
  finalizeTournament,
  playWholeDraw,
  prepareTournament,
  registerApproved,
  uniqueTag,
} from '../support/factories.js'

// Grupos + eliminatória: configuração, fase de grupos, geração da eliminatória com os classificados,
// trava dos grupos, encerramento com colocação e as telas (admin e público).

interface GkoMatch {
  id: string
  round: number
  roundLabel: string | null
  groupKey: string | null
  stage: 'group' | 'knockout' | null
  status: string
  registration1Id: string | null
  registration2Id: string | null
}

interface GroupStandings {
  groups: { key: string; rows: { position: number; registrationId: string; wins: number }[] }[]
}

const matchesOf = (drawId: string) => api.get<GkoMatch[]>(`/draws/${drawId}/matches`)

async function prepared(athleteCount = 8) {
  return prepareTournament({ athleteCount, drawType: 'group_then_elimination', status: 'in_progress' })
}

test.describe('grupos + eliminatória (API)', () => {
  test('padrão: 8 inscritos viram 2 grupos de 4, todos contra todos em cada grupo', async () => {
    const p = await prepared()
    const matches = await matchesOf(p.draw.id)
    const groups = matches.filter((m) => m.stage === 'group')
    expect(groups).toHaveLength(12) // 2 grupos x 6 partidas
    expect(new Set(groups.map((m) => m.groupKey))).toEqual(new Set(['A', 'B']))
    expect(groups.some((m) => m.roundLabel === 'Grupo A · Rodada 1')).toBe(true)
    // A eliminatória nasce no sorteio, com as vagas vazias (2 semifinais + final).
    const knockout = matches.filter((m) => m.stage === 'knockout')
    expect(knockout).toHaveLength(3)
    expect(knockout.every((m) => m.registration1Id === null && m.registration2Id === null)).toBe(true)
  })

  test('configuração personalizada: grupos, pessoas por grupo e classificados', async () => {
    const t = await createTournament({ status: 'in_progress' })
    const c = await createCategory(t.id, { drawType: 'group_then_elimination' })
    await registerApproved(c.id, await createAthletes(9, { gender: 'M' }))

    const bad = await apiCall<{ code: string; error: string }>('POST', `/draws/generate/${c.id}`, { mode: 'random', groupCount: 5 })
    expect(bad.status).toBe(422)
    expect(bad.body.code).toBe('INVALID_GROUP_CONFIG')
    expect(bad.body.error).toContain('máximo é 4 grupos')

    const tooMany = await apiCall<{ error: string }>('POST', `/draws/generate/${c.id}`, { mode: 'random', groupCount: 3, advancePerGroup: 3 })
    expect(tooMany.status).toBe(422)

    const ok = await api.post<{ draw: { id: string; config: { groupCount: number; advancePerGroup: number } }; matchCount: number }>(
      `/draws/generate/${c.id}`,
      { mode: 'random', groupSize: 3, advancePerGroup: 1 },
    )
    expect(ok.draw.config).toEqual({ groupCount: 3, advancePerGroup: 1 })
    expect(ok.matchCount).toBe(12) // 3 grupos de 3 pessoas (9 partidas) + eliminatória com 3 classificados (3 partidas)
  })

  test('eliminatória só depois dos grupos; encerrar exige a eliminatória; grupos travam; colocação final', async () => {
    const p = await prepared()
    // A eliminatória já existe desde o sorteio: gerar de novo é recusado.
    const early = await apiCall<{ code: string }>('POST', `/draws/${p.draw.id}/knockout`)
    expect(early.status).toBe(409)
    expect(early.body.code).toBe('KNOCKOUT_ALREADY_GENERATED')

    // Só a fase de grupos: a eliminatória ainda tem partidas pendentes.
    for (const m of (await matchesOf(p.draw.id)).filter((x) => x.stage === 'group')) {
      await api.post(`/draws/matches/${m.id}/result`, { status: 'completed', sets: [{ setNumber: 1, score1: 21, score2: 0 }, { setNumber: 2, score1: 21, score2: 0 }] })
    }
    const standings = await api.get<GroupStandings>(`/draws/${p.draw.id}/standings`)
    expect(standings.groups.map((g) => g.key)).toEqual(['A', 'B'])
    expect(standings.groups.every((g) => g.rows.length === 4)).toBe(true)

    // Grupos terminados, eliminatória com partidas pendentes: não dá para encerrar.
    const premature = await apiCall<{ code: string; details: { incomplete: string[] } }>('POST', `/tournaments/${p.tournament.id}/finalize`)
    expect(premature.status).toBe(400)
    expect(premature.body.details.incomplete[0]).toContain('partida(s) pendente(s)')

    // Os classificados são os dois primeiros de cada grupo.
    const all = await matchesOf(p.draw.id)
    const semis = all.filter((m) => m.stage === 'knockout' && m.round === 2)
    const inSemis = new Set(semis.flatMap((m) => [m.registration1Id, m.registration2Id]))
    const expected = standings.groups.flatMap((g) => g.rows.slice(0, 2).map((r) => r.registrationId))
    expect(inSemis).toEqual(new Set(expected))

    // Corrigir um resultado de grupo sem mudar os classificados é livre, mesmo com as vagas já preenchidas.
    const groupMatch = all.find((m) => m.stage === 'group')!
    const same = await apiCall('POST', `/draws/matches/${groupMatch.id}/result`, {
      sets: [{ setNumber: 1, score1: 21, score2: 0 }, { setNumber: 2, score1: 21, score2: 0 }],
      status: 'completed',
    })
    expect(same.status).toBe(200)

    await playWholeDraw(p.draw.id)
    await finalizeTournament(p.tournament.id)
    const regs = await api.get<{ finalPlacement: number | null }[]>(`/tournaments/categories/${p.category.id}/registrations`)
    // Campeão, vice, 3º e 4º (disputa de 3º lugar, 8 inscritos) e quatro eliminados nos grupos (5º: como quem cai nas quartas de uma chave de 8).
    expect(regs.map((r) => r.finalPlacement).sort()).toEqual([1, 2, 3, 4, 5, 5, 5, 5])
  })

  test('corrigir resultado de grupo que muda um classificado exige confirmar o ressorteio da eliminatória', async () => {
    const p = await prepared()
    const win = (slot: 1 | 2) => [{ setNumber: 1, score1: slot === 1 ? 21 : 0, score2: slot === 1 ? 0 : 21 }, { setNumber: 2, score1: slot === 1 ? 21 : 0, score2: slot === 1 ? 0 : 21 }]
    // Quem tem o menor id vence: a classificação de cada grupo fica sem empates (3, 2, 1 e 0 vitórias).
    for (const m of (await matchesOf(p.draw.id)).filter((x) => x.stage === 'group')) {
      await api.post(`/draws/matches/${m.id}/result`, { status: 'completed', sets: win(m.registration1Id! < m.registration2Id! ? 1 : 2) })
    }
    const before = await api.get<GroupStandings>(`/draws/${p.draw.id}/standings`)
    const groupA = before.groups.find((g) => g.key === 'A')!.rows
    const [second, third] = [groupA[1]!.registrationId, groupA[2]!.registrationId]
    let all = await matchesOf(p.draw.id)
    const knockoutWith = (reg: string) => all.find((m) => m.stage === 'knockout' && m.round === 2 && (m.registration1Id === reg || m.registration2Id === reg))!
    // O 2º do grupo A já jogou a semifinal; o resultado dela deve cair junto com a vaga.
    const semi = knockoutWith(second)
    await api.post(`/draws/matches/${semi.id}/result`, { status: 'completed', sets: win(1) })

    // Inverte o jogo entre o 2º e o 3º do grupo A: o 3º passa a se classificar no lugar do 2º.
    const duel = all.find((m) => m.stage === 'group' && m.groupKey === 'A' && [m.registration1Id, m.registration2Id].includes(second) && [m.registration1Id, m.registration2Id].includes(third))!
    const flipped = win(duel.registration1Id === third ? 1 : 2)
    const refused = await apiCall<{ code: string }>('POST', `/draws/matches/${duel.id}/result`, { status: 'completed', sets: flipped })
    expect(refused.status).toBe(409)
    expect(refused.body.code).toBe('GROUPS_RESEED_REQUIRED')
    // Recusado, nada mudou: a vaga e o resultado da semifinal continuam.
    all = await matchesOf(p.draw.id)
    expect(all.find((m) => m.id === semi.id)!.status).toBe('completed')

    const ok = await apiCall('POST', `/draws/matches/${duel.id}/result`, { status: 'completed', sets: flipped, reseed: true })
    expect(ok.status).toBe(200)
    all = await matchesOf(p.draw.id)
    const after = all.find((m) => m.id === semi.id)!
    expect(after.status).toBe('pending')
    expect([after.registration1Id, after.registration2Id]).toContain(third)
    expect([after.registration1Id, after.registration2Id]).not.toContain(second)
    const inSemis = new Set(all.filter((m) => m.stage === 'knockout' && m.round === 2).flatMap((m) => [m.registration1Id, m.registration2Id]))
    const now = await api.get<GroupStandings>(`/draws/${p.draw.id}/standings`)
    expect(inSemis).toEqual(new Set(now.groups.flatMap((g) => g.rows.slice(0, 2).map((r) => r.registrationId))))
  })

  test('chave antiga sem eliminatória: gera as vagas sem refazer e preenche as dos grupos já terminados', async () => {
    const p = await prepared()
    const groupMatches = (await matchesOf(p.draw.id)).filter((m) => m.stage === 'group')
    // Só o grupo A termina antes de a eliminatória existir.
    for (const m of groupMatches.filter((x) => x.groupKey === 'A')) {
      await api.post(`/draws/matches/${m.id}/result`, { status: 'completed', sets: [{ setNumber: 1, score1: 21, score2: 0 }, { setNumber: 2, score1: 21, score2: 0 }] })
    }
    await stripKnockout(p.draw.id)
    expect((await matchesOf(p.draw.id)).some((m) => m.stage === 'knockout')).toBe(false)

    const res = await api.post<{ matchCount: number; filledMatches: number }>(`/draws/${p.draw.id}/knockout`)
    expect(res.matchCount).toBe(4) // 2 semifinais, final e disputa de 3º lugar (8 inscritos)
    expect(res.filledMatches).toBe(2)

    const standings = await api.get<GroupStandings>(`/draws/${p.draw.id}/standings`)
    const topA = standings.groups.find((g) => g.key === 'A')!.rows.slice(0, 2).map((r) => r.registrationId)
    const all = await matchesOf(p.draw.id)
    const inSemis = all.filter((m) => m.stage === 'knockout' && m.round === 2).flatMap((m) => [m.registration1Id, m.registration2Id]).filter(Boolean)
    expect(new Set(inSemis)).toEqual(new Set(topA))
    // Os grupos seguem como estavam e a chave não pode ser gerada duas vezes.
    expect(all.filter((m) => m.stage === 'group')).toHaveLength(12)
    const again = await apiCall<{ code: string }>('POST', `/draws/${p.draw.id}/knockout`)
    expect(again.body.code).toBe('KNOCKOUT_ALREADY_GENERATED')

    // Terminando o grupo B, o resto da eliminatória se preenche como numa chave nova.
    for (const m of groupMatches.filter((x) => x.groupKey === 'B')) {
      await api.post(`/draws/matches/${m.id}/result`, { status: 'completed', sets: [{ setNumber: 1, score1: 21, score2: 0 }, { setNumber: 2, score1: 21, score2: 0 }] })
    }
    const done = (await matchesOf(p.draw.id)).filter((m) => m.stage === 'knockout' && m.round === 2)
    expect(done.every((m) => m.registration1Id && m.registration2Id)).toBe(true)
  })

  test('refazer a chave apaga a eliminatória e permite nova configuração', async () => {
    const p = await prepared()
    await playWholeDraw(p.draw.id)
    await api.post(`/draws/${p.draw.id}/unpublish`) // chave publicada não é ressorteada
    const res = await api.post<{ matchCount: number }>(`/draws/${p.draw.id}/redraw`, { mode: 'random', groupCount: 4, advancePerGroup: 1 })
    expect(res.matchCount).toBe(8) // 4 grupos de 2 (4 partidas) + eliminatória com 4 classificados (3 partidas + disputa de 3º lugar)
    const after = await matchesOf(p.draw.id)
    expect(after.filter((m) => m.stage === 'group').every((m) => m.status === 'pending')).toBe(true)
  })
})

test.describe('grupos + eliminatória (interface)', () => {
  test('o admin configura os grupos, sorteia, termina os grupos e gera a eliminatória', async ({ page }) => {
    const tag = uniqueTag()
    const tournament = await createTournament({ status: 'in_progress', name: `GKO UI ${tag}` })
    const category = await createCategory(tournament.id, { drawType: 'group_then_elimination', name: `Grupos ${tag}` })
    await registerApproved(category.id, await createAthletes(8, { gender: 'M', prefix: 'GKOUI' }))

    await page.goto(`${PROFILE_PATH}/admin/tournaments/${tournament.id}`)
    await page.getByRole('tab', { name: 'Chaveamento' }).click()
    await page.getByLabel('Número de grupos').fill('9') // inválido para 8 inscritos
    await page.getByRole('button', { name: 'Sortear chave' }).click()
    await expect(page.getByRole('alert').filter({ hasText: 'máximo é 4 grupos' })).toBeVisible()

    await page.getByLabel('Número de grupos').fill('2')
    await page.getByLabel('Classificados por grupo').fill('2')
    await page.getByRole('button', { name: 'Sortear chave' }).click()
    await expect(page.getByRole('heading', { name: 'Grupo A' })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Grupo B' })).toBeVisible()
    await expect(page.getByRole('region', { name: /^Classificação do Grupo A/ })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Gerar eliminatória' })).toHaveCount(0) // a eliminatória já existe

    const drawId = (await api.get<{ id: string }[]>(`/tournaments/categories/${category.id}/draws`))[0]!.id
    await playWholeDraw(drawId)
    await page.reload()
    await page.getByRole('tab', { name: 'Chaveamento' }).click()
    await expect(page.getByRole('region', { name: /^Chave de/ })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Gerar eliminatória' })).toHaveCount(0)
  })

  test('o formato "Grupos + eliminatória" aparece no cadastro de categorias', async ({ page }) => {
    const tournament = await createTournament({ status: 'draft' })
    await page.goto(`${PROFILE_PATH}/admin/tournaments/${tournament.id}`)
    await page.getByRole('tab', { name: 'Configurações' }).click()
    await page.getByLabel('Formato').selectOption('group_then_elimination')
    await page.getByLabel('Nome da categoria').fill('Fase de grupos e mata-mata')
    await page.getByRole('button', { name: 'Criar categoria' }).click()
    await expect(page.getByRole('listitem').filter({ hasText: 'Fase de grupos e mata-mata' }).getByText(/Grupos \+ eliminatória/)).toBeVisible()
  })

  for (const theme of THEMES) {
    test(`portal e admin sem violações de acessibilidade (${theme})`, async ({ page }) => {
      const p = await prepared()
      await playWholeDraw(p.draw.id)
      await useTheme(page, theme)

      await page.goto(`${PROFILE_PATH}/t/${p.tournament.slug}?aba=chaves`)
      await expect(page.getByRole('heading', { name: 'Grupo A' })).toBeVisible()
      await expect(page.getByRole('region', { name: /^Chave de/ })).toBeVisible()
      await settle(page)
      await expectNoViolations(page, `grupos + eliminatória público [${theme}]`)

      await page.goto(`${PROFILE_PATH}/admin/tournaments/${p.tournament.id}`)
      await page.getByRole('tab', { name: 'Chaveamento' }).click()
      await expect(page.getByRole('heading', { name: 'Grupo A' })).toBeVisible()
      await settle(page)
      await expectNoViolations(page, `grupos + eliminatória admin [${theme}]`)
    })
  }
})

