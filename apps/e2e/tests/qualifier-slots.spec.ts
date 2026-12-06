import { expect, test } from '@playwright/test'
import { api, apiCall } from '../support/api.js'
import {
  createAthletes, createCategory, createTournament, generateDraw, listMatches, playWholeDraw, publishDraw,
  recordResult, setQualifierSlots, SIDE1_WINS, SIDE2_WINS,
  type Category, type Discipline, type Draw, type Match, type Tournament,
} from '../support/factories.js'

// Vagas de outra categoria: o destino reserva N vagas para os colocados da origem; a vaga entra no sorteio
// sem cabeça, não joga enquanto aberta e é preenchida (ou vira bye) quando a origem termina.

interface Entrant {
  id: string
  athleteId: string
  athlete2Id: string | null
}
interface BracketRegistration {
  id: string
  athleteId: string | null
  athlete2Id: string | null
  pairId: string | null
  athleteName: string | null
  qualifierLabel: string | null
}
interface SlotView {
  registrationId: string
  placement: number
  label: string
  state: 'open' | 'filled' | 'void'
  participantName: string | null
  notes: string | null
}

async function enter(categoryId: string, count: number, discipline: Discipline): Promise<Entrant[]> {
  const doubles = discipline === 'MD'
  const athletes = await createAthletes(doubles ? count * 2 : count, { gender: discipline === 'WS' ? 'F' : 'M' })
  const entrants: Entrant[] = []
  for (let i = 0; i < count; i++) {
    const reg = await api.post<Entrant>(`/tournaments/categories/${categoryId}/register`, {
      athleteId: athletes[doubles ? i * 2 : i]!.id,
      ...(doubles ? { athlete2Id: athletes[i * 2 + 1]!.id } : {}),
    })
    entrants.push(await api.post<Entrant>(`/registrations/${reg.id}/approve`, {}))
  }
  return entrants
}

interface Setup {
  tournament: Tournament
  origin: Category
  originEntrants: Entrant[]
  originDraw: Draw
  dest: Category
}

/** Torneio em andamento com origem sorteada (4 inscritos) e destino com `destCount` inscritos e `slots` vagas, sem chave. */
async function setup(options: { discipline?: Discipline; originName: string; destName: string; destCount: number; slots: number }): Promise<Setup> {
  const discipline = options.discipline ?? 'MS'
  const tournament = await createTournament({ status: 'in_progress' })
  const origin = await createCategory(tournament.id, { name: options.originName, discipline })
  const dest = await createCategory(tournament.id, { name: options.destName, discipline })
  const originEntrants = await enter(origin.id, 4, discipline)
  await enter(dest.id, options.destCount, discipline)
  const originDraw = await generateDraw(origin.id)
  await setQualifierSlots(dest.id, { sourceCategoryId: origin.id, count: options.slots })
  return { tournament, origin, originEntrants, originDraw, dest }
}

async function generateAndPublish(categoryId: string): Promise<Draw> {
  const draw = await generateDraw(categoryId)
  await publishDraw(draw.id)
  return draw
}

const bracketOf = async (tournamentId: string, categoryId: string): Promise<BracketRegistration[]> => {
  const all = await api.get<{ category: { id: string }; registrations: BracketRegistration[] }[]>(`/tournaments/${tournamentId}/brackets`)
  return all.find((b) => b.category.id === categoryId)?.registrations ?? []
}
const slotsOf = (tournamentId: string) => api.get<SlotView[]>(`/tournaments/${tournamentId}/qualifier-slots`)
const final = (matches: Match[]) => matches.find((m) => m.round === 1 && m.stage !== 'third_place')!
const involving = (matches: Match[], regId: string) => matches.find((m) => m.registration1Id === regId || m.registration2Id === regId)!
const sets = (list: readonly { score1: number; score2: number }[]) => list.map((s, i) => ({ setNumber: i + 1, ...s }))
const code = (body: unknown) => (body as { code?: string }).code

test.describe('vagas de outra categoria (API)', () => {
  test('vaga aberta aparece sem atleta, não joga e é preenchida com o campeão da origem', async () => {
    const s = await setup({ originName: 'Simples Masculino Origem', destName: 'Simples Masculino Destino', destCount: 3, slots: 1 })
    const draw = await generateAndPublish(s.dest.id)

    const registrations = await bracketOf(s.tournament.id, s.dest.id)
    const slot = registrations.find((r) => r.qualifierLabel !== null)!
    expect(slot).toMatchObject({ athleteId: null, athleteName: null, qualifierLabel: 'Campeão de Simples Masculino Origem' })
    const publicList = await api.get<BracketRegistration[]>(`/tournaments/categories/${s.dest.id}/registrations`)
    expect(publicList.find((r) => r.id === slot.id)).toMatchObject({ athleteId: null, qualifierLabel: 'Campeão de Simples Masculino Origem' })

    const matches = await listMatches(draw.id)
    for (const m of matches.filter((x) => x.round === Math.max(...matches.map((y) => y.round)))) {
      expect(m.registration1Id).not.toBeNull()
      expect(m.registration2Id).not.toBeNull()
    }
    const slotMatch = involving(matches, slot.id)

    const result = await apiCall('POST', `/draws/matches/${slotMatch.id}/result`, { sets: sets(SIDE1_WINS), status: 'completed' })
    expect(result.status).toBe(422)
    expect(code(result.body)).toBe('QUALIFIER_SLOT_PENDING')
    const start = await apiCall('POST', `/draws/matches/${slotMatch.id}/live/start`)
    expect(start.status).toBe(422)
    expect(code(start.body)).toBe('QUALIFIER_SLOT_PENDING')
    expect((await slotsOf(s.tournament.id))[0]).toMatchObject({ registrationId: slot.id, state: 'open', participantName: null })

    await playWholeDraw(s.originDraw.id)
    const originFinal = final(await listMatches(s.originDraw.id))
    const champion = s.originEntrants.find((e) => e.id === originFinal.registration1Id)!
    const filled = (await bracketOf(s.tournament.id, s.dest.id)).find((r) => r.id === slot.id)!
    expect(filled.athleteId).toBe(champion.athleteId)
    expect((await slotsOf(s.tournament.id))[0]).toMatchObject({ state: 'filled' })
    await recordResult(slotMatch.id)
  })

  test('N=2 com o vice já inscrito no destino: a vaga do vice vira bye e o adversário avança', async () => {
    const s = await setup({ originName: 'Simples Masculino Origem', destName: 'Simples Masculino Destino', destCount: 5, slots: 2 })
    // Joga só as semifinais para conhecer o vice (lado 2 da final), inscreve-o no destino e sorteia.
    for (const m of (await listMatches(s.originDraw.id)).filter((x) => x.round === 2)) await recordResult(m.id)
    const originFinal = final(await listMatches(s.originDraw.id))
    const vice = s.originEntrants.find((e) => e.id === originFinal.registration2Id)!
    await api.post(`/registrations/${(await api.post<{ id: string }>(`/tournaments/categories/${s.dest.id}/register`, { athleteId: vice.athleteId })).id}/approve`, {})
    const draw = await generateAndPublish(s.dest.id)

    const viceSlot = (await slotsOf(s.tournament.id)).find((x) => x.placement === 2)!
    const before = involving(await listMatches(draw.id), viceSlot.registrationId)
    const opponentId = before.registration1Id === viceSlot.registrationId ? before.registration2Id : before.registration1Id
    expect(opponentId).not.toBeNull()

    // A origem só termina com a disputa de 3º lugar jogada (4 a 8 inscritos): joga a final e a disputa.
    await playWholeDraw(s.originDraw.id)

    const after = await listMatches(draw.id)
    expect(after.some((m) => m.registration1Id === viceSlot.registrationId || m.registration2Id === viceSlot.registrationId)).toBe(false)
    const next = after.find((m) => m.id === before.nextMatchId)!
    expect([next.registration1Id, next.registration2Id]).toContain(opponentId)
    const slots = await slotsOf(s.tournament.id)
    expect(slots.find((x) => x.placement === 2)).toMatchObject({ state: 'void' })
    expect(slots.find((x) => x.placement === 2)!.notes).toBeTruthy()
    expect(slots.find((x) => x.placement === 1)).toMatchObject({ state: 'filled' })
  })

  test('corrigir a final da origem troca o preenchimento da vaga', async () => {
    const s = await setup({ originName: 'Simples Masculino Origem', destName: 'Simples Masculino Destino', destCount: 3, slots: 1 })
    await generateAndPublish(s.dest.id)
    const slot = (await slotsOf(s.tournament.id))[0]!
    await playWholeDraw(s.originDraw.id)
    const finalMatch = final(await listMatches(s.originDraw.id))
    const first = s.originEntrants.find((e) => e.id === finalMatch.registration1Id)!
    const second = s.originEntrants.find((e) => e.id === finalMatch.registration2Id)!
    const slotAthlete = async () => (await bracketOf(s.tournament.id, s.dest.id)).find((r) => r.id === slot.registrationId)!.athleteId
    expect(await slotAthlete()).toBe(first.athleteId)

    await recordResult(finalMatch.id, SIDE2_WINS)
    expect(await slotAthlete()).toBe(second.athleteId)
  })

  test('duplas masculinas: a vaga é preenchida com a dupla campeã', async () => {
    const s = await setup({ discipline: 'MD', originName: 'Duplas Masculinas Origem', destName: 'Duplas Masculinas Destino', destCount: 3, slots: 1 })
    await generateAndPublish(s.dest.id)
    const slot = (await bracketOf(s.tournament.id, s.dest.id)).find((r) => r.qualifierLabel !== null)!
    expect(slot).toMatchObject({ athleteId: null, qualifierLabel: 'Campeão de Duplas Masculinas Origem' })

    await playWholeDraw(s.originDraw.id)
    const originFinal = final(await listMatches(s.originDraw.id))
    const champion = s.originEntrants.find((e) => e.id === originFinal.registration1Id)!
    const filled = (await bracketOf(s.tournament.id, s.dest.id)).find((r) => r.id === slot.id)!
    expect(filled.athleteId).toBe(champion.athleteId)
    expect(filled.athlete2Id).toBe(champion.athlete2Id)
    expect(filled.pairId).not.toBeNull()
  })

  test('categorias femininas usam o rótulo no feminino', async () => {
    const s = await setup({ discipline: 'WS', originName: 'Simples Feminino Origem', destName: 'Simples Feminino Destino', destCount: 2, slots: 2 })
    await generateAndPublish(s.dest.id)
    const labels = (await bracketOf(s.tournament.id, s.dest.id)).flatMap((r) => (r.qualifierLabel ? [r.qualifierLabel] : []))
    expect(labels.sort()).toEqual(['Campeã de Simples Feminino Origem', 'Vice de Simples Feminino Origem'])
  })

  test('recusas: formato, quantidade, inscrição gerida e origem', async () => {
    const t = await createTournament({ status: 'in_progress' })
    const origin = await createCategory(t.id, { name: 'Origem', discipline: 'MS' })
    const dest = await createCategory(t.id, { name: 'Destino', discipline: 'MS' })
    const robin = await createCategory(t.id, { name: 'Todos contra todos', discipline: 'MS', drawType: 'round_robin' })
    const patchSlots = (categoryId: string, count: number) =>
      apiCall('PATCH', `/tournaments/categories/${categoryId}`, { qualifierSlots: { sourceCategoryId: origin.id, count } })

    const format = await patchSlots(robin.id, 1)
    expect(format.status).toBe(422)
    expect(code(format.body)).toBe('QUALIFIER_SLOTS_FORMAT')

    const tooHigh = await patchSlots(dest.id, 3)
    expect(tooHigh.status).toBe(422)
    expect(code(tooHigh.body)).toBe('QUALIFIER_COUNT_TOO_HIGH')

    await setQualifierSlots(dest.id, { sourceCategoryId: origin.id, count: 1 })
    const slot = (await slotsOf(t.id))[0]!
    const edit = await apiCall('PATCH', `/registrations/${slot.registrationId}`, { seed: 1 })
    expect(edit.status).toBe(409)
    expect(code(edit.body)).toBe('QUALIFIER_SLOT_MANAGED')
    const remove = await apiCall('DELETE', `/tournaments/registrations/${slot.registrationId}`)
    expect(remove.status).toBe(409)
    expect(code(remove.body)).toBe('QUALIFIER_SLOT_MANAGED')

    const deleteOrigin = await apiCall('DELETE', `/tournaments/categories/${origin.id}`)
    expect(deleteOrigin.status).toBe(409)
    expect(code(deleteOrigin.body)).toBe('CATEGORY_IS_QUALIFIER_SOURCE')
  })

  test('vaga que já venceu a primeira fase não muda quando a final da origem é corrigida', async () => {
    const s = await setup({ originName: 'Simples Masculino Origem', destName: 'Simples Masculino Destino', destCount: 3, slots: 1 })
    const draw = await generateAndPublish(s.dest.id)
    const slot = (await slotsOf(s.tournament.id))[0]!
    await playWholeDraw(s.originDraw.id)
    const finalMatch = final(await listMatches(s.originDraw.id))
    const first = s.originEntrants.find((e) => e.id === finalMatch.registration1Id)!
    const slotAthlete = async () => (await bracketOf(s.tournament.id, s.dest.id)).find((r) => r.id === slot.registrationId)!.athleteId
    expect(await slotAthlete()).toBe(first.athleteId)

    // A vaga vence a própria partida da primeira fase (o lado que ela ocupa).
    const slotMatch = involving(await listMatches(draw.id), slot.registrationId)
    await recordResult(slotMatch.id, slotMatch.registration1Id === slot.registrationId ? SIDE1_WINS : SIDE2_WINS)

    await recordResult(finalMatch.id, SIDE2_WINS)
    expect(await slotAthlete()).toBe(first.athleteId)
    expect((await slotsOf(s.tournament.id))[0]).toMatchObject({ state: 'filled' })
  })

  test('1 inscrito e 2 vagas: a geração recusa com QUALIFIER_SLOTS_UNPLACEABLE', async () => {
    const s = await setup({ originName: 'Simples Masculino Origem', destName: 'Simples Masculino Destino', destCount: 1, slots: 2 })
    const res = await apiCall('POST', `/draws/generate/${s.dest.id}`, { mode: 'random' })
    expect(res.status).toBe(422)
    expect(code(res.body)).toBe('QUALIFIER_SLOTS_UNPLACEABLE')
  })

  test('a fila ao vivo não lista a partida com vaga aberta', async () => {
    const s = await setup({ originName: 'Simples Masculino Origem', destName: 'Simples Masculino Destino', destCount: 3, slots: 1 })
    const draw = await generateAndPublish(s.dest.id)
    const slot = (await slotsOf(s.tournament.id))[0]!
    const matches = await listMatches(draw.id)
    const slotMatch = involving(matches, slot.registrationId)
    const other = matches.find((m) => m.round === slotMatch.round && m.id !== slotMatch.id)!

    const queue = await api.get<{ matchId: string }[]>(`/tournaments/${s.tournament.id}/live/queue`)
    expect(queue.some((q) => q.matchId === slotMatch.id)).toBe(false)
    expect(queue.some((q) => q.matchId === other.id)).toBe(true)
  })

  test('configurar vagas em categoria que já tem chave: CATEGORY_HAS_DRAW', async () => {
    const t = await createTournament({ status: 'in_progress' })
    const origin = await createCategory(t.id, { name: 'Origem', discipline: 'MS' })
    const dest = await createCategory(t.id, { name: 'Destino', discipline: 'MS' })
    await enter(origin.id, 4, 'MS')
    await enter(dest.id, 2, 'MS')
    await generateDraw(dest.id)

    const res = await apiCall('PATCH', `/tournaments/categories/${dest.id}`, { qualifierSlots: { sourceCategoryId: origin.id, count: 1 } })
    expect(res.status).toBe(409)
    expect(code(res.body)).toBe('CATEGORY_HAS_DRAW')
  })

  test('ciclo entre duas categorias: QUALIFIER_CYCLE', async () => {
    const t = await createTournament({ status: 'in_progress' })
    const a = await createCategory(t.id, { name: 'Categoria A', discipline: 'MS' })
    const b = await createCategory(t.id, { name: 'Categoria B', discipline: 'MS' })
    await setQualifierSlots(b.id, { sourceCategoryId: a.id, count: 1 })

    const res = await apiCall('PATCH', `/tournaments/categories/${a.id}`, { qualifierSlots: { sourceCategoryId: b.id, count: 1 } })
    expect(res.status).toBe(409)
    expect(code(res.body)).toBe('QUALIFIER_CYCLE')
  })
})
