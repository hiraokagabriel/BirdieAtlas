import { expect, test } from '@playwright/test'
import { api, apiCall } from '../support/api.js'
import {
  acceptTenantLink,
  completeTournament,
  createAthlete,
  createRankingWithRules,
  createTenant,
  finalizeTournament,
  prepareTournament,
  proposeTenantLink,
  revokeTenantLink,
  uniqueTag,
  type Athlete,
  type Tenant,
} from '../support/factories.js'

// Ranking do perfil pai (Fase C2): torneios oficiais encerrados dos filhos com vínculo aceito entram no ranking
// do pai, e a mesma pessoa (mesmo código) é somada. Ano distante para não colidir com outros specs.

const YEAR = 2098
const PLACEMENT_POINTS: Record<number, number> = { 1: 105, 2: 75 } // regra: 100/70 + 5 de participação

interface EntryAthlete {
  id: string
  name: string
  tenantSlug?: string
}
interface Entry {
  id: string
  totalPoints: number
  tournamentsCount: number
  athleteId: string
  athlete: EntryAthlete | null
}

interface Setup {
  parent: Tenant
  child: Tenant
  linkId: string
  rankingId: string
  /** Original do filho, com cópia importada no pai. */
  x: Athlete
  xCopyId: string
  /** Só do filho. */
  y: Athlete
  childTournamentId: string
  /** Pontos de X e Y no torneio do filho. */
  pointsX: number
  pointsY: number
}

async function entriesOf(rankingId: string, parentSlug: string): Promise<{ list: Entry[]; raw: string }> {
  const res = await apiCall<{ data: Entry[] }>('GET', `/rankings/${rankingId}/entries?pageSize=100`, undefined, { tenant: parentSlug })
  expect(res.status).toBe(200)
  return { list: res.body.data, raw: JSON.stringify(res.body) }
}

/** O recálculo do pai roda fora da requisição: espera o ranking chegar ao tamanho esperado. */
async function waitForEntries(rankingId: string, parentSlug: string, count: number): Promise<void> {
  await expect.poll(async () => (await entriesOf(rankingId, parentSlug)).list.length, { timeout: 10_000 }).toBe(count)
}

function rowsOf(list: Entry[], name: string): Entry[] {
  return list.filter((e) => e.athlete?.name === name)
}

/** Pai e filho vinculados, ranking MS do pai com regra `local`, torneio local do filho (X e Y) encerrado. */
async function setup(): Promise<Setup> {
  const parent = await createTenant()
  const child = await createTenant()
  const link = await proposeTenantLink(parent.slug, child.id)
  await acceptTenantLink(child.slug, link.id)
  const ranking = await createRankingWithRules({ year: YEAR, level: 'local', tenant: parent.slug })

  const x = await createAthlete({ name: `Xavier Pai Filho ${uniqueTag()}`, birthYear: 1990, tenant: child.slug })
  const y = await createAthlete({ name: `Yago Só Filho ${uniqueTag()}`, birthYear: 1991, tenant: child.slug })
  const copy = await apiCall<{ id: string }>('POST', '/athletes/import-from-profile', { sourceAthleteId: x.id, birthYear: 1990 }, { tenant: parent.slug })
  expect(copy.status).toBe(201)

  const prepared = await prepareTournament({
    tenant: child.slug,
    level: 'local',
    kind: 'official',
    startDate: `${YEAR}-03-10`,
    endDate: `${YEAR}-03-12`,
    athletes: [x, y],
  })
  const report = await completeTournament(prepared, child.slug)
  await waitForEntries(ranking.id, parent.slug, 2)
  const placementOf = (id: string) => report.report[0]?.podium.find((p) => p.athleteId === id)?.placement ?? 0
  return {
    parent, child, linkId: link.id, rankingId: ranking.id,
    x, xCopyId: copy.body.id, y,
    childTournamentId: prepared.tournament.id,
    pointsX: PLACEMENT_POINTS[placementOf(x.id)] ?? -1,
    pointsY: PLACEMENT_POINTS[placementOf(y.id)] ?? -1,
  }
}

test.describe('API', () => {
  test('X (original do filho, cópia no pai) aparece uma vez, com o id da cópia e sem perfil de origem de outro', async () => {
    const s = await setup()
    expect(s.pointsX).toBeGreaterThan(0)
    const { list } = await entriesOf(s.rankingId, s.parent.slug)
    const rows = rowsOf(list, s.x.name)
    expect(rows).toHaveLength(1)
    expect(rows[0]?.athleteId).toBe(s.xCopyId)
    expect(rows[0]?.athlete?.tenantSlug).toBe(s.parent.slug)
    expect(rows[0]?.totalPoints).toBe(s.pointsX)
    expect(rows[0]?.tournamentsCount).toBe(1)
  })

  test('Y (só do filho) aparece com o perfil do filho', async () => {
    const s = await setup()
    const { list } = await entriesOf(s.rankingId, s.parent.slug)
    const rows = rowsOf(list, s.y.name)
    expect(rows).toHaveLength(1)
    expect(rows[0]?.athleteId).toBe(s.y.id)
    expect(rows[0]?.athlete?.tenantSlug).toBe(s.child.slug)
    expect(rows[0]?.totalPoints).toBe(s.pointsY)
  })

  test('as entradas nunca trazem birthYear', async () => {
    const s = await setup()
    const { list, raw } = await entriesOf(s.rankingId, s.parent.slug)
    expect(list.length).toBeGreaterThanOrEqual(2)
    expect(raw).not.toContain('birthYear')
  })

  test('torneio próprio do pai com X soma os pontos e tournamentsCount vai a 2', async () => {
    const s = await setup()
    const other = await createAthlete({ tenant: s.parent.slug })
    const xInParent: Athlete = { id: s.xCopyId, name: s.x.name, gender: 'M', publicCode: s.x.publicCode }
    const own = await prepareTournament({
      tenant: s.parent.slug,
      level: 'local',
      kind: 'official',
      startDate: `${YEAR}-05-10`,
      endDate: `${YEAR}-05-12`,
      athletes: [xInParent, other],
    })
    const report = await completeTournament(own, s.parent.slug)
    const placement = report.report[0]?.podium.find((p) => p.athleteId === s.xCopyId)?.placement ?? 0
    const ownPoints = PLACEMENT_POINTS[placement] ?? -1
    expect(ownPoints).toBeGreaterThan(0)
    await api.post(`/tournaments/${own.tournament.id}/award-points`, undefined, { tenant: s.parent.slug })

    await expect.poll(async () => {
      const row = rowsOf((await entriesOf(s.rankingId, s.parent.slug)).list, s.x.name)[0]
      return [row?.totalPoints, row?.tournamentsCount]
    }, { timeout: 10_000 }).toEqual([s.pointsX + ownPoints, 2])
    const { list } = await entriesOf(s.rankingId, s.parent.slug)
    expect(rowsOf(list, s.x.name)).toHaveLength(1)
  })

  test('torneio do filho em outro ano ou de nível sem regra no pai não conta', async () => {
    const s = await setup()
    const lastYear = await prepareTournament({
      tenant: s.child.slug, level: 'local', kind: 'official',
      startDate: `${YEAR - 1}-03-10`, endDate: `${YEAR - 1}-03-12`, athleteCount: 2,
    })
    await completeTournament(lastYear, s.child.slug)
    const noRule = await prepareTournament({
      tenant: s.child.slug, level: 'state', kind: 'official',
      startDate: `${YEAR}-04-10`, endDate: `${YEAR}-04-12`, athleteCount: 2,
    })
    await completeTournament(noRule, s.child.slug)

    // Ausência não tem sinal para esperar: o poll só garante o estado final; recálculo tardio de um torneio excluído não é detectável.
    await expect.poll(async () => (await entriesOf(s.rankingId, s.parent.slug)).list.length, { timeout: 10_000 }).toBe(2)
    const { list } = await entriesOf(s.rankingId, s.parent.slug)
    for (const a of [...lastYear.athletes, ...noRule.athletes]) expect(rowsOf(list, a.name)).toHaveLength(0)
    expect(list).toHaveLength(2) // só X e Y, do torneio local de 2098
  })

  test('reabrir o torneio do filho tira os pontos do ranking do pai', async () => {
    const s = await setup()
    expect((await entriesOf(s.rankingId, s.parent.slug)).list.length).toBe(2)
    await api.post(`/tournaments/${s.childTournamentId}/reopen`, undefined, { tenant: s.child.slug })
    await waitForEntries(s.rankingId, s.parent.slug, 0)
    const { list } = await entriesOf(s.rankingId, s.parent.slug)
    expect(rowsOf(list, s.x.name)).toHaveLength(0)
    expect(rowsOf(list, s.y.name)).toHaveLength(0)

    await finalizeTournament(s.childTournamentId, s.child.slug)
    await waitForEntries(s.rankingId, s.parent.slug, 2)
  })

  test('revogar o vínculo tira os pontos do ranking do pai', async () => {
    const s = await setup()
    expect((await entriesOf(s.rankingId, s.parent.slug)).list.length).toBe(2)
    await revokeTenantLink(s.parent.slug, s.linkId)
    await waitForEntries(s.rankingId, s.parent.slug, 0)
  })
})

test.describe('página pública do ranking do pai', () => {
  test('mostra X sem rótulo de origem e Y com o nome do filho e link para o perfil dele', async ({ page }) => {
    const s = await setup()
    await page.goto(`/p/${s.parent.slug}/ranking`)
    const table = page.getByRole('region', { name: 'Classificação' })

    const rowX = table.getByRole('row', { name: new RegExp(s.x.name) })
    await expect(rowX).toHaveCount(1)
    await expect(rowX.getByRole('link', { name: s.x.name })).toHaveAttribute('href', `/p/${s.parent.slug}/a/${s.xCopyId}`)
    await expect(rowX).not.toContainText(s.child.name)

    const rowY = table.getByRole('row', { name: new RegExp(s.y.name) })
    await expect(rowY).toContainText(`· ${s.child.name}`)
    await expect(rowY.getByRole('link', { name: s.y.name })).toHaveAttribute('href', `/p/${s.child.slug}/a/${s.y.id}`)
  })
})
