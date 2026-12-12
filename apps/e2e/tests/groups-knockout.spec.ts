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
  position: number
  roundLabel: string | null
  groupKey: string | null
  stage: 'group' | 'knockout' | null
  status: string
  registration1Id: string | null
  registration2Id: string | null
  slot1Source?: { groupKey: string; rank: number } | null
  slot2Source?: { groupKey: string; rank: number } | null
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

  test('critério de desempate por categoria e pelo campeonato: ressorteia a eliminatória não jogada e protege a jogada', async () => {
    const p = await prepared()
    const groupA = (await api.get<GroupStandings>(`/draws/${p.draw.id}/standings`)).groups.find((g) => g.key === 'A')!.rows.map((r) => r.registrationId).sort()
    const [a, b, c, d] = groupA as [string, string, string, string]
    // Resultado de cada jogo do grupo A: [vencedor, perdedor, pontos do perdedor em cada set].
    // a vence todos (3 vitórias); b>c, c>d, d>b formam um ciclo: o desempate de 2º a 4º é por pontos.
    // Saldo de pontos: d (-4) à frente de c (-8). Pontos feitos: c (114) à frente de d (80).
    const plan: [string, string, number][] = [[a, b, 0], [a, d, 0], [a, c, 17], [d, b, 0], [b, c, 19], [c, d, 19]]
    const sets = (m: GkoMatch, winner: string, loserPoints: number) => [1, 2].map((setNumber) => (
      m.registration1Id === winner ? { setNumber, score1: 21, score2: loserPoints } : { setNumber, score1: loserPoints, score2: 21 }
    ))
    let all = await matchesOf(p.draw.id)
    for (const [winner, loser, loserPoints] of plan) {
      const m = all.find((x) => x.stage === 'group' && x.groupKey === 'A' && [x.registration1Id, x.registration2Id].includes(winner) && [x.registration1Id, x.registration2Id].includes(loser))!
      await api.post(`/draws/matches/${m.id}/result`, { status: 'completed', sets: sets(m, winner, loserPoints) })
    }
    for (const m of all.filter((x) => x.stage === 'group' && x.groupKey === 'B')) {
      await api.post(`/draws/matches/${m.id}/result`, { status: 'completed', sets: sets(m, m.registration1Id! < m.registration2Id! ? m.registration1Id! : m.registration2Id!, 0) })
    }
    const inSemis = async () => new Set((await matchesOf(p.draw.id)).filter((m) => m.stage === 'knockout' && m.round === 2).flatMap((m) => [m.registration1Id, m.registration2Id]))
    expect(await inSemis()).toContain(d)
    expect(await inSemis()).not.toContain(c)

    type TiebreakResult = { tiebreak: string; categories: { status: string; reseeded: number }[]; code?: string }
    // Valor fora da lista e formato sem desempate são recusados.
    expect((await apiCall('PUT', `/tournaments/categories/${p.category.id}/tiebreak`, { tiebreak: 'sorteio' })).status).toBe(400)
    const single = await createCategory(p.tournament.id, { name: 'Eliminatória', drawType: 'single_elimination' })
    expect((await apiCall<TiebreakResult>('PUT', `/tournaments/categories/${single.id}/tiebreak`, { tiebreak: 'points_for' })).body.code).toBe('TIEBREAK_NOT_APPLICABLE')

    // Pelo campeonato inteiro: troca para pontos feitos, a classificação e a eliminatória seguem o novo critério.
    const whole = await apiCall<TiebreakResult>('PUT', `/tournaments/${p.tournament.id}/tiebreak`, { tiebreak: 'points_for' })
    expect(whole.status).toBe(200)
    expect(whole.body.categories).toEqual([expect.objectContaining({ status: 'applied', reseeded: 1 })])
    expect(await inSemis()).toContain(c)
    expect(await inSemis()).not.toContain(d)
    const standings = await api.get<GroupStandings>(`/draws/${p.draw.id}/standings`)
    expect(standings.groups.find((g) => g.key === 'A')!.rows.map((r) => r.registrationId)).toEqual([a, c, d, b])
    const cats = await api.get<{ id: string; drawConfig: { tiebreak?: string } | null }[]>(`/tournaments/${p.tournament.id}/categories`)
    expect(cats.find((x) => x.id === p.category.id)!.drawConfig?.tiebreak).toBe('points_for')
    // Repetir o mesmo critério não muda nada.
    expect((await apiCall<TiebreakResult>('PUT', `/tournaments/categories/${p.category.id}/tiebreak`, { tiebreak: 'points_for' })).body.categories[0]!.status).toBe('unchanged')

    // Com a semifinal do 2º colocado já jogada, voltar ao critério antigo trocaria a vaga: recusa e não altera nada.
    all = await matchesOf(p.draw.id)
    const semi = all.find((m) => m.stage === 'knockout' && m.round === 2 && [m.registration1Id, m.registration2Id].includes(c))!
    await api.post(`/draws/matches/${semi.id}/result`, { status: 'completed', sets: [{ setNumber: 1, score1: 21, score2: 0 }, { setNumber: 2, score1: 21, score2: 0 }] })
    const back = await apiCall<TiebreakResult>('PUT', `/tournaments/categories/${p.category.id}/tiebreak`, { tiebreak: 'bwf' })
    expect(back.status).toBe(200)
    expect(back.body.categories[0]).toMatchObject({ status: 'blocked', reseeded: 0 })
    expect((await matchesOf(p.draw.id)).find((m) => m.id === semi.id)!.status).toBe('completed')
    const after = await api.get<{ id: string; drawConfig: { tiebreak?: string } | null }[]>(`/tournaments/${p.tournament.id}/categories`)
    expect(after.find((x) => x.id === p.category.id)!.drawConfig?.tiebreak).toBe('points_for')
  })

  test('editar as vagas da eliminatória com os grupos terminados refaz os classificados; depois de um jogo, recusa', async () => {
    const p = await prepared()
    const winSets = (slot: 1 | 2) => [1, 2].map((setNumber) => ({ setNumber, score1: slot === 1 ? 21 : 0, score2: slot === 1 ? 0 : 21 }))
    for (const m of (await matchesOf(p.draw.id)).filter((x) => x.stage === 'group')) {
      await api.post(`/draws/matches/${m.id}/result`, { status: 'completed', sets: winSets(m.registration1Id! < m.registration2Id! ? 1 : 2) })
    }
    const standings = await api.get<GroupStandings>(`/draws/${p.draw.id}/standings`)
    const regOf = (src: { groupKey: string; rank: number }) => standings.groups.find((g) => g.key === src.groupKey)!.rows[src.rank - 1]!.registrationId

    // Troca os dois lados da primeira semifinal pelos da segunda (ordem da chave: lado 1 de p = índice p-1, lado 2 = n-p).
    const byPosition = (await matchesOf(p.draw.id)).filter((m) => m.stage === 'knockout' && m.round === 2).sort((a, b) => a.position - b.position)
    const [top, bottom] = byPosition as [GkoMatch, GkoMatch]
    const next = [bottom.slot1Source, top.slot1Source, top.slot2Source, bottom.slot2Source]
    const ok = await apiCall<{ code?: string }>('PUT', `/draws/${p.draw.id}/knockout/layout`, { slots: next })
    expect(ok.status).toBe(200)
    const after = (await matchesOf(p.draw.id)).filter((m) => m.stage === 'knockout' && m.round === 2).sort((a, b) => a.position - b.position)
    expect(after[0]!.slot1Source).toEqual(bottom.slot1Source)
    expect(after[0]!.registration1Id).toBe(regOf(bottom.slot1Source!))
    expect(after[1]!.registration1Id).toBe(regOf(top.slot1Source!))
    expect(after[1]!.slot2Source).toEqual(next[2])
    expect(after.every((m) => m.status === 'pending')).toBe(true)

    // Com um jogo da eliminatória começado, a chave trava.
    await api.post(`/draws/matches/${after[0]!.id}/result`, { status: 'completed', sets: winSets(1) })
    const locked = await apiCall<{ code?: string }>('PUT', `/draws/${p.draw.id}/knockout/layout`, { slots: [next[1], next[0], next[2], next[3]] })
    // A semifinal 1 já foi jogada: a vaga dela não muda mais (a partida 2 ainda podia, mas a troca pedida mexe na 1).
    expect(locked.status).toBe(422)
    expect(locked.body.code).toBe('LOCKED_SLOT')
  })

  test('com um jogo da eliminatória começado, só muda o que vem adiante e a resposta avisa o que se perde', async () => {
    const p = await prepareTournament({ athleteCount: 16, drawType: 'group_then_elimination', status: 'in_progress' })
    const winSets = (slot: 1 | 2) => [1, 2].map((setNumber) => ({ setNumber, score1: slot === 1 ? 21 : 0, score2: slot === 1 ? 0 : 21 }))
    for (const m of (await matchesOf(p.draw.id)).filter((x) => x.stage === 'group')) {
      await api.post(`/draws/matches/${m.id}/result`, { status: 'completed', sets: winSets(m.registration1Id! < m.registration2Id! ? 1 : 2) })
    }
    const knockout = async () => (await matchesOf(p.draw.id)).filter((m) => m.stage === 'knockout')
    const first = (await knockout()).filter((m) => m.round === 3).sort((a, b) => a.position - b.position) // quartas (4 grupos, 8 vagas)
    expect(first).toHaveLength(4)
    const slotsOf = (list: GkoMatch[]) => {
      const out: (GkoMatch['slot1Source'])[] = new Array(8).fill(null)
      for (const m of list) { out[m.position - 1] = m.slot1Source; out[8 - m.position] = m.slot2Source }
      return out
    }
    const current = slotsOf(first)
    // Joga a partida 1 das quartas: só ela trava (a semifinal que ela alimenta ainda não começou).
    await api.post(`/draws/matches/${first[0]!.id}/result`, { status: 'completed', sets: winSets(1) })

    // Trocar uma vaga travada é recusado.
    const swapLocked = [...current]; [swapLocked[0], swapLocked[2]] = [swapLocked[2]!, swapLocked[0]!]
    const refused = await apiCall<{ code?: string }>('PUT', `/draws/${p.draw.id}/knockout/layout`, { slots: swapLocked })
    expect(refused.status).toBe(422)
    expect(refused.body.code).toBe('LOCKED_SLOT')

    // Trocar as partidas 3 e 4 (ainda por jogar) de lugar vale, e o impacto vem antes de gravar (dryRun).
    const next = [...current]
    ;[next[2], next[3]] = [next[3]!, next[2]!] // lado 1 das partidas 3 e 4
    ;[next[4], next[5]] = [next[5]!, next[4]!] // lado 2 das partidas 4 e 3 (índices n-p)
    const preview = await apiCall<{ impact: { lockedPositions: number[]; replacedSlots: number; clearedSchedule: number[] } }>('PUT', `/draws/${p.draw.id}/knockout/layout`, { slots: next, dryRun: true })
    expect(preview.status).toBe(200)
    expect(preview.body.impact.lockedPositions).toEqual([1])
    expect(preview.body.impact.replacedSlots).toBeGreaterThan(0)
    expect(slotsOf(await knockout().then((l) => l.filter((m) => m.round === 3)))).toEqual(current) // dryRun não gravou

    const ok = await apiCall<{ impact: { replacedSlots: number } }>('PUT', `/draws/${p.draw.id}/knockout/layout`, { slots: next })
    expect(ok.status).toBe(200)
    const after = (await knockout()).filter((m) => m.round === 3).sort((a, b) => a.position - b.position)
    expect(slotsOf(after)).toEqual(next)
    // A partida jogada continua com resultado e as mesmas pessoas.
    expect(after[0]).toMatchObject({ status: 'completed', registration1Id: first[0]!.registration1Id, registration2Id: first[0]!.registration2Id })
  })

  test('com um jogo da eliminatória começado, a edição direto na chave mostra as vagas só das partidas livres', async ({ page }) => {
    const p = await prepareTournament({ athleteCount: 16, drawType: 'group_then_elimination', status: 'in_progress' })
    const win = [1, 2].map((setNumber) => ({ setNumber, score1: 21, score2: 0 }))
    for (const m of (await matchesOf(p.draw.id)).filter((x) => x.stage === 'group')) {
      await api.post(`/draws/matches/${m.id}/result`, { status: 'completed', sets: win.map((x) => (m.registration1Id! < m.registration2Id! ? x : { ...x, score1: 0, score2: 21 })) })
    }
    const quarter1 = (await matchesOf(p.draw.id)).find((m) => m.stage === 'knockout' && m.round === 3 && m.position === 1)!
    await api.post(`/draws/matches/${quarter1.id}/result`, { status: 'completed', sets: win })

    await page.goto(`${PROFILE_PATH}/admin/tournaments/${p.tournament.id}`)
    await page.getByRole('tab', { name: 'Chaveamento' }).click()
    page.once('dialog', (dialog) => void dialog.accept())
    await page.getByRole('button', { name: 'Editar vagas na chave' }).click()
    await expect(page.getByLabel('Partida 2, lado 1')).toBeVisible()
    await expect(page.getByLabel('Partida 1, lado 1')).toHaveCount(0)
  })

  test('o admin edita as vagas direto na chave, com um prompt para seguir e outro para salvar', async ({ page }) => {
    const p = await prepared()
    const slotsOf = async () => (await matchesOf(p.draw.id)).filter((m) => m.stage === 'knockout' && m.round === 2).sort((a, b) => a.position - b.position)
    const [top, bottom] = (await slotsOf()) as [GkoMatch, GkoMatch]
    await page.goto(`${PROFILE_PATH}/admin/tournaments/${p.tournament.id}`)
    await page.getByRole('tab', { name: 'Chaveamento' }).click()

    // Cada prompt do sistema é esperado antes do clique que o abre, e respondido na hora.
    const answer = async (click: () => Promise<void>, accept: boolean, contains: string) => {
      const opened = page.waitForEvent('dialog')
      const clicked = click() // o clique só termina depois de o prompt ser respondido
      const dialog = await opened
      expect(dialog.message()).toContain(contains)
      if (accept) await dialog.accept()
      else await dialog.dismiss()
      await clicked
    }
    const startButton = page.getByRole('button', { name: 'Editar vagas na chave' })
    // Recusar o primeiro prompt não abre a edição.
    await answer(() => startButton.click(), false, 'Quer seguir')
    await expect(page.getByRole('button', { name: 'Salvar alterações' })).toHaveCount(0)

    await answer(() => startButton.click(), true, 'Quer seguir')
    const wanted = `${bottom.slot1Source!.groupKey}:${bottom.slot1Source!.rank}`
    await page.getByLabel('Partida 1, lado 1').selectOption(wanted)
    // Nada foi gravado antes de confirmar o salvamento.
    expect((await slotsOf())[0]!.slot1Source).toEqual(top.slot1Source)

    // Recusar o prompt de salvar mantém o rascunho e não grava.
    const save = page.getByRole('button', { name: /^Salvar alterações/ })
    await answer(() => save.click(), false, 'Salvar as alterações')
    expect((await slotsOf())[0]!.slot1Source).toEqual(top.slot1Source)

    await answer(() => save.click(), true, 'Salvar as alterações')
    await expect(startButton).toBeVisible()
    expect((await slotsOf())[0]!.slot1Source).toEqual(bottom.slot1Source)
    expect((await slotsOf())[1]!.slot1Source).toEqual(top.slot1Source)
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

  test('o admin troca o critério de desempate de uma categoria pela aba Configurações', async ({ page }) => {
    const tag = uniqueTag()
    const tournament = await createTournament({ status: 'in_progress', name: `Desempate UI ${tag}` })
    const category = await createCategory(tournament.id, { drawType: 'group_then_elimination', name: `Grupos ${tag}` })
    await registerApproved(category.id, await createAthletes(8, { gender: 'M', prefix: 'DESUI' }))

    await page.goto(`${PROFILE_PATH}/admin/tournaments/${tournament.id}`)
    await page.getByRole('tab', { name: 'Configurações' }).click()
    await page.getByRole('button', { name: 'Critério de desempate' }).click()
    const dialog = page.getByRole('dialog', { name: 'Critério de desempate' })
    await expect(dialog.getByText('a eliminatória que ainda não foi jogada é ressorteada')).toBeVisible()
    await dialog.getByLabel('Aplicar em').selectOption({ label: `Grupos ${tag}` })
    await dialog.getByText('Pontos totais feitos', { exact: true }).click()
    await dialog.getByRole('button', { name: 'Aplicar e ressortear' }).click()
    await expect(dialog.getByRole('status')).toContainText('Critério “Pontos totais feitos” aplicado.')
    await expect(dialog.getByRole('status')).toContainText(`Grupos ${tag}`)
    const [cat] = await api.get<{ drawConfig: { tiebreak?: string } | null }[]>(`/tournaments/${tournament.id}/categories`)
    expect(cat?.drawConfig?.tiebreak).toBe('points_for')
    await dialog.getByRole('button', { name: 'Fechar' }).first().click()
    await expect(dialog).toBeHidden()
  })

  for (const theme of THEMES) {
    test(`diálogo do critério de desempate sem violações de acessibilidade (${theme})`, async ({ page }) => {
      const tournament = await createTournament({ status: 'in_progress', name: `Desempate A11y ${uniqueTag()}` })
      await createCategory(tournament.id, { drawType: 'round_robin', name: 'Todos contra todos' })
      await useTheme(page, theme)
      await page.goto(`${PROFILE_PATH}/admin/tournaments/${tournament.id}`)
      await page.getByRole('tab', { name: 'Configurações' }).click()
      await page.getByRole('button', { name: 'Critério de desempate' }).click()
      await expect(page.getByRole('dialog', { name: 'Critério de desempate' })).toBeVisible()
      await settle(page)
      await expectNoViolations(page, `critério de desempate [${theme}]`)
    })
  }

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

