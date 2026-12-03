import { expect, test } from '@playwright/test'
import { PROFILE_PATH } from '../support/env.js'
import { api, apiCall } from '../support/api.js'
import { createAthlete, createCategory, createTournament, uniqueTag } from '../support/factories.js'

// Editar um avulso dentro do torneio amistoso: vale para o jogador em todo lugar; nome repetido pede mescla.

type Reg = { id: string; athleteId: string | null; athleteName: string | null; athleteGender: string | null; athleteGuest: boolean; athleteGenderMismatch: boolean }
type Guest = { id: string; name: string; gender: string; birthYear: number | null }
type ErrorBody = { error: string; code?: string; details?: { candidate: { id: string; name: string; guest: boolean; registrations: string[] } } }

const regsOf = async (tournamentId: string) => (await api.get<{ data: Reg[] }>(`/registrations/tournament/${tournamentId}?pageSize=100`)).data
const guestNamed = async (name: string) => (await api.get<{ data: Guest[] }>(`/athletes?guest=true&search=${encodeURIComponent(name)}`)).data[0]!

async function setup(tag: string) {
  const tournament = await createTournament({ name: `Amistoso Edição ${tag}`, kind: 'friendly', status: 'registration_open' })
  const singles = await createCategory(tournament.id, { name: 'Simples Masculino', discipline: 'MS' })
  const other = await createCategory(tournament.id, { name: 'Simples Masculino B', discipline: 'MS' })
  await api.post(`/tournaments/categories/${singles.id}/guests`, { text: `Rafa Edita ${tag}` })
  // Em outra categoria: dois avulsos na mesma categoria não se juntam (o atleta apareceria duas vezes).
  await api.post(`/tournaments/categories/${other.id}/guests`, { text: `Rafael Edita ${tag} (2005)` })
  return { tournament, rafa: await guestNamed(`Rafa Edita ${tag}`), rafael: await guestNamed(`Rafael Edita ${tag}`) }
}

test('API: edita nome, ano e gênero; gênero fora da categoria é marcado; nome repetido pede mescla', async () => {
  const tag = uniqueTag()
  const { tournament, rafa, rafael } = await setup(tag)

  // Edição simples: o nome muda para todos.
  const edited = await api.put<{ merged: boolean; name: string }>(`/athletes/${rafa.id}/guest`, { name: `Rafa Editado ${tag}`, birthYear: 2001 })
  expect(edited).toMatchObject({ merged: false, name: `Rafa Editado ${tag}` })
  expect(await guestNamed(`Rafa Editado ${tag}`)).toMatchObject({ id: rafa.id, birthYear: 2001 })

  // Gênero errado para a categoria: a inscrição vem marcada.
  await api.put(`/athletes/${rafa.id}/guest`, { gender: 'F' })
  const flagged = (await regsOf(tournament.id)).find((r) => r.athleteId === rafa.id)!
  expect(flagged).toMatchObject({ athleteGender: 'F', athleteGuest: true, athleteGenderMismatch: true })
  await api.put(`/athletes/${rafa.id}/guest`, { gender: 'M' })

  // Homônimo: pede confirmação (anos 2001 e 2005 são pessoas diferentes, então primeiro iguala o ano).
  const sameName = await apiCall<ErrorBody>('PUT', `/athletes/${rafa.id}/guest`, { name: `Rafael Edita ${tag}`, birthYear: null })
  expect(sameName.status).toBe(409)
  expect(sameName.body.code).toBe('NAME_CONFLICT')
  expect(sameName.body.details?.candidate).toMatchObject({ id: rafael.id, guest: true })
  expect(sameName.body.details?.candidate.registrations.length).toBe(1)
  // Nada foi salvo.
  expect((await guestNamed(`Rafa Editado ${tag}`)).id).toBe(rafa.id)

  // Confirmando: edita e junta; o avulso editado some e o destino fica com a inscrição.
  const merged = await api.put<{ merged: boolean; id: string }>(`/athletes/${rafa.id}/guest`, { name: `Rafael Edita ${tag}`, birthYear: null, mergeIntoId: rafael.id })
  expect(merged).toMatchObject({ merged: true, id: rafael.id })
  expect((await api.get<{ data: Guest[] }>(`/athletes?guest=true&search=${encodeURIComponent(tag)}`)).data.map((g) => g.id)).toEqual([rafael.id])
  expect((await regsOf(tournament.id)).every((r) => r.athleteId === rafael.id || r.athleteId !== rafa.id)).toBe(true)
})

test('API: nome igual ao de atleta cadastrado oferece juntar; cadastrado não é editável aqui', async () => {
  const tag = uniqueTag()
  const { rafa } = await setup(tag)
  const registered = await createAthlete({ name: `Rafael Cadastrado ${tag}`, gender: 'M' })

  const clash = await apiCall<ErrorBody>('PUT', `/athletes/${rafa.id}/guest`, { name: `Rafael Cadastrado ${tag}` })
  expect(clash.body).toMatchObject({ code: 'NAME_CONFLICT' })
  expect(clash.body.details?.candidate).toMatchObject({ id: registered.id, guest: false })

  const refused = await apiCall<ErrorBody>('PUT', `/athletes/${registered.id}/guest`, { name: `Outro Nome ${tag}` })
  expect(refused.status).toBe(409)
  expect(refused.body.code).toBe('ATHLETE_NOT_GUEST')

  const oneWord = await apiCall<ErrorBody>('PUT', `/athletes/${rafa.id}/guest`, { name: 'Sozinho' })
  expect(oneWord.status).toBe(400)
})

test('tela: edita o jogador na aba Inscrições, vê o aviso de gênero e confirma a mescla', async ({ page }) => {
  const tag = uniqueTag()
  const { tournament, rafa } = await setup(tag)

  await page.goto(`${PROFILE_PATH}/admin/tournaments/${tournament.id}`)
  await page.getByRole('button', { name: `Editar jogador: Rafa Edita ${tag}` }).click()
  const dialog = page.getByRole('dialog', { name: 'Editar jogador' })
  await dialog.getByLabel('Nome e sobrenome').fill(`Rafa Novo ${tag}`)
  await dialog.getByText('Feminino', { exact: true }).click()
  await dialog.getByRole('button', { name: 'Salvar' }).click()
  await expect(page.getByRole('link', { name: `Rafa Novo ${tag}: ver partidas (abre em nova aba)` })).toBeVisible()
  await expect(page.getByText(/Gênero não confere com a categoria/)).toBeVisible()

  // Nome igual ao do outro avulso: o diálogo mostra os dados dele e pede confirmação.
  await page.getByRole('button', { name: `Editar jogador: Rafa Novo ${tag}` }).click()
  const again = page.getByRole('dialog', { name: 'Editar jogador' })
  await again.getByLabel('Nome e sobrenome').fill(`Rafael Edita ${tag}`)
  await again.getByText('Masculino', { exact: true }).click()
  await again.getByLabel('Ano de nascimento').fill('2005')
  await again.getByRole('button', { name: 'Salvar' }).click()
  const confirm = page.getByRole('dialog', { name: `Juntar com Rafael Edita ${tag}?` })
  await expect(confirm.getByText('Jogador avulso')).toBeVisible()
  await expect(confirm.getByText('2005')).toBeVisible()
  await confirm.getByRole('button', { name: 'Juntar' }).click()
  await expect(confirm).toBeHidden()
  await expect(page.getByRole('link', { name: `Rafa Novo ${tag}: ver partidas (abre em nova aba)` })).toBeHidden()
  expect((await api.get<{ data: Guest[] }>(`/athletes?guest=true&search=${encodeURIComponent(tag)}`)).data).toHaveLength(1)
  expect(rafa.id).toBeTruthy()
})
