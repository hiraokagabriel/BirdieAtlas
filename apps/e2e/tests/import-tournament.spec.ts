import { readFileSync } from 'node:fs'
import { PROFILE_PATH } from '../support/env.js'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { api, apiCall } from '../support/api.js'
import { expectNoViolations } from '../support/axe.js'
import { settle, THEMES, useTheme } from '../support/wcag-page.js'
import { affiliate, createAthlete, createCategory, createClub, createTournament, generateDraw, registerApproved, createAthletes, transition, uniqueTag } from '../support/factories.js'

// Importação de torneio por planilha: API (validação, resolução de atletas e clubes, gravação) e tela
// (modelo para baixar, leitura de .xlsx e .csv, relatório de erros).

interface Report {
  ok: boolean
  dryRun: boolean
  errors: { sheet: string; row: number; field: string; message: string }[]
  warnings: { message: string }[]
  summary: {
    tournament: { name: string; slug: string; kind: string }
    categories: number
    registrations: number
    athletes: { existing: number; created: number }
    clubs: { existing: number; created: number }
    pairs: { existing: number; created: number }
  }
  tournamentId?: string
}

const tournament = (name: string, extra: Record<string, string> = {}) => ({ name, startDate: '15/11/2099', endDate: '17/11/2099', ...extra })

// Oficial: cria atletas cadastrados e clube. No amistoso, os nomes viram avulsos sem clube (friendly-guests.spec).
function payload(tag: string, dryRun: boolean, kind = 'Oficial') {
  return {
    dryRun,
    tournament: tournament(`Importado ${tag}`, { kind, city: 'Campinas', state: 'sp' }),
    categories: [
      { row: 2, name: 'Simples A', discipline: 'Simples Masculino', drawType: 'Suíço', maxEntries: '8' },
      { row: 3, name: 'Duplas F', discipline: 'Duplas Femininas', drawType: 'Grupos + eliminatória' },
    ],
    entries: [
      { row: 2, category: 'Simples A', athlete: `Novo ${tag} Um`, gender: 'M', club: `Clube Novo ${tag}`, seed: '1' },
      { row: 3, category: 'Simples A', athlete: `Novo ${tag} Dois`, gender: 'M', club: `Clube Novo ${tag}`, status: 'Pendente' },
      { row: 4, category: 'Duplas F', athlete: `Nova ${tag} Ana`, partner: `Nova ${tag} Bia`, gender: 'F', partnerGender: 'F', club: `Clube Novo ${tag}` },
    ],
  }
}

test.describe('importar torneio (API)', () => {
  test('verificar não grava nada e conta o que seria criado', async () => {
    const tag = uniqueTag()
    const res = await apiCall<Report>('POST', '/import/tournament', payload(tag, true))
    expect(res.status).toBe(200)
    expect(res.body).toMatchObject({ ok: true, dryRun: true, errors: [] })
    expect(res.body.summary).toMatchObject({
      categories: 2,
      registrations: 3,
      athletes: { created: 4, existing: 0 },
      clubs: { created: 1 },
      pairs: { created: 1, existing: 0 },
      tournament: { kind: 'official', slug: `importado-${tag}` },
    })
    expect((await apiCall('GET', `/tournaments/by-slug/importado-${tag}`)).status).toBe(404)
  })

  test('importar cria torneio oficial, categorias, atletas, clube, dupla e inscrições', async () => {
    const tag = uniqueTag()
    const res = await apiCall<Report>('POST', '/import/tournament', payload(tag, false))
    expect(res.status).toBe(201)
    const id = res.body.tournamentId!

    const t = await api.get<{ kind: string; status: string; state: string; city: string }>(`/tournaments/${id}`)
    expect(t).toMatchObject({ kind: 'official', status: 'draft', state: 'SP', city: 'Campinas' })

    const categories = await api.get<{ name: string; discipline: string; drawType: string; maxEntries: number | null }[]>(`/tournaments/${id}/categories`)
    expect(categories.map((c) => [c.name, c.discipline, c.drawType, c.maxEntries]).sort()).toEqual([
      ['Duplas F', 'WD', 'group_then_elimination', null],
      ['Simples A', 'MS', 'swiss', 8],
    ])

    const regs = (await api.get<{ data: { athleteName: string; athlete2Name: string | null; status: string; seed: number | null }[] }>(`/registrations/tournament/${id}`)).data
    expect(regs).toHaveLength(3)
    expect(regs.find((r) => r.athleteName === `Novo ${tag} Um`)).toMatchObject({ status: 'approved', seed: 1 })
    expect(regs.find((r) => r.athleteName === `Novo ${tag} Dois`)?.status).toBe('pending')
    // A dupla guarda os atletas em ordem canônica (por id), então a ordem Ana/Bia não é fixa.
    const doubles = regs.find((r) => r.athlete2Name)!
    expect([doubles.athleteName, doubles.athlete2Name].map((n) => n?.split(' ').pop()).sort()).toEqual(['Ana', 'Bia'])

    const found = await api.get<{ data: { name: string; clubName: string | null }[] }>(`/athletes?search=${encodeURIComponent(`Novo ${tag}`)}`)
    expect(found.data).toHaveLength(2)
    expect(found.data.every((a) => a.clubName === `Clube Novo ${tag}`)).toBe(true)
  })

  test('reconhece atletas e clubes já cadastrados (sem diferenciar acento) e desfaz homônimos pelo clube', async () => {
    const tag = uniqueTag()
    const clubA = await createClub({ name: `Clube Alfa ${tag}` })
    const clubB = await createClub({ name: `Clube Beta ${tag}` })
    const name = `Zélia Homônima ${tag}`
    const a = await createAthlete({ name, gender: 'F' })
    const b = await createAthlete({ name, gender: 'F' })
    await affiliate(a.id, clubA.id)
    await affiliate(b.id, clubB.id)
    const solo = await createAthlete({ name: `Joaquim Único ${tag}`, gender: 'M' })

    const base = {
      dryRun: true,
      tournament: tournament(`Existentes ${tag}`),
      categories: [{ row: 2, name: 'F', discipline: 'WS' }, { row: 3, name: 'M', discipline: 'MS' }],
    }
    const ambiguous = await apiCall<Report>('POST', '/import/tournament', {
      ...base,
      entries: [{ row: 2, category: 'F', athlete: name }, { row: 3, category: 'M', athlete: `JOAQUIM UNICO ${tag}` }],
    })
    expect(ambiguous.body.ok).toBe(false)
    expect(ambiguous.body.errors).toHaveLength(1)
    expect(ambiguous.body.errors[0]).toMatchObject({ sheet: 'Inscritos', row: 2, message: expect.stringContaining('Informe o clube para eu saber qual é') })

    const fine = await apiCall<Report>('POST', '/import/tournament', {
      ...base,
      entries: [{ row: 2, category: 'F', athlete: name, club: `clube beta ${tag}` }, { row: 3, category: 'M', athlete: `JOAQUIM UNICO ${tag}` }],
    })
    expect(fine.body).toMatchObject({ ok: true })
    expect(fine.body.summary.athletes).toEqual({ existing: 2, created: 0 })
    expect(fine.body.summary.clubs.created).toBe(0)

    // Nome único com outro clube na planilha: usa o cadastro existente e avisa.
    await affiliate(solo.id, clubA.id)
    const moved = await apiCall<Report>('POST', '/import/tournament', {
      ...base,
      entries: [{ row: 2, category: 'F', athlete: name, club: `Clube Beta ${tag}` }, { row: 3, category: 'M', athlete: `Joaquim Único ${tag}`, club: `Clube Beta ${tag}` }],
    })
    expect(moved.body).toMatchObject({ ok: true })
    expect(moved.body.summary.athletes).toEqual({ existing: 2, created: 0 })
    expect(moved.body.warnings).toContainEqual(expect.objectContaining({ message: expect.stringContaining(`já está cadastrado(a) no clube Clube Alfa ${tag}`) }))

    // Homônimos no mesmo clube: sem e-mail, só diferenciando o nome no cadastro.
    const c = await createAthlete({ name, gender: 'F' })
    await affiliate(c.id, clubB.id)
    const sameClub = await apiCall<Report>('POST', '/import/tournament', {
      ...base,
      entries: [{ row: 2, category: 'F', athlete: name, club: `Clube Beta ${tag}` }],
    })
    expect(sameClub.body.ok).toBe(false)
    expect(sameClub.body.errors[0]).toMatchObject({ row: 2, message: expect.stringContaining(`no clube Clube Beta ${tag}. Diferencie o nome no cadastro`) })
  })

  test('erros apontam aba, linha e campo; importar de verdade com erro responde 422 e não grava', async () => {
    const tag = uniqueTag()
    const bad = {
      dryRun: false,
      tournament: tournament(`Com Erros ${tag}`),
      categories: [{ row: 2, name: 'Fem', discipline: 'Simples Feminino' }, { row: 3, name: 'Ruim', discipline: 'Veteranos' }],
      entries: [
        { row: 2, category: 'Fem', athlete: `Novo ${tag}` }, // sem sexo: deduzido da categoria (sem erro)
        { row: 3, category: 'Fem', athlete: `Homem ${tag}`, gender: 'M' }, // gênero errado para a disciplina
        { row: 4, category: 'Nenhuma', athlete: 'X', gender: 'M' },
      ],
    }
    const res = await apiCall<{ code: string; details: Report }>('POST', '/import/tournament', bad)
    expect(res.status).toBe(422)
    expect(res.body.code).toBe('IMPORT_INVALID')
    const messages = res.body.details.errors.map((e) => `${e.sheet}:${e.row}:${e.field}`)
    expect(messages).toEqual(expect.arrayContaining(['Categorias:3:Disciplina', 'Inscritos:3:Sexo', 'Inscritos:4:Categoria']))
    expect((await apiCall('GET', `/tournaments/by-slug/com-erros-${tag}`)).status).toBe(404)
  })

  test('endereço: gerado com sufixo se já existir; informado e repetido é erro', async () => {
    const tag = uniqueTag()
    const input = { dryRun: false, tournament: tournament(`Mesmo Nome ${tag}`), categories: [{ row: 2, name: 'A', discipline: 'MS' }], entries: [] }
    const first = await apiCall<Report>('POST', '/import/tournament', input)
    const second = await apiCall<Report>('POST', '/import/tournament', input)
    expect(first.body.summary.tournament.slug).toBe(`mesmo-nome-${tag}`)
    expect(second.body.summary.tournament.slug).toBe(`mesmo-nome-${tag}-2`)

    const taken = await apiCall<Report>('POST', '/import/tournament', { ...input, dryRun: true, tournament: tournament('X', { slug: `mesmo-nome-${tag}` }) })
    expect(taken.body.errors.some((e) => e.field === 'Endereço (slug)')).toBe(true)
  })
})

async function openDialog(page: Page) {
  await page.goto(`${PROFILE_PATH}/admin/tournaments`)
  await page.getByRole('button', { name: 'Importar planilha' }).click()
  return page.getByRole('dialog', { name: 'Importar torneio por planilha' })
}

test.describe('importar torneio (tela)', () => {
  test('o modelo .xlsx baixado é lido de volta, com os exemplos ignorados', async ({ page }) => {
    const dialog = await openDialog(page)
    const downloadPromise = page.waitForEvent('download')
    await dialog.getByRole('link', { name: 'Baixar modelo (.xlsx)' }).click()
    const download = await downloadPromise
    expect(download.suggestedFilename()).toBe('modelo-importacao-campeonato.xlsx')
    const file = join(tmpdir(), `modelo-${uniqueTag()}.xlsx`)
    await download.saveAs(file)

    await dialog.locator('input[type="file"]').setInputFiles(file)
    await expect(dialog.getByText(/Lidas 0 categorias e 0 inscrições/)).toBeVisible()
    await expect(dialog.getByText('3 linhas de exemplo ignoradas.')).toBeVisible()
  })

  test('CSV com erros mostra a tabela de erros e não oferece importar', async ({ page }) => {
    const tag = uniqueTag()
    const csv = [
      'Categoria;Atleta;Parceiro(a);Sexo;Clube;Disciplina;Formato',
      `Simples A;Fulano ${tag};;M;Clube ${tag};Simples Masculino;Todos contra todos`,
      `Simples A;Beltrano ${tag};;F;;;`, // sexo F em categoria masculina
      `Duplas;Sicrano ${tag};;M;;Duplas Masculinas;`, // dupla sem parceiro
    ].join('\r\n')
    const dialog = await openDialog(page)
    await dialog.locator('input[type="file"]').setInputFiles({ name: 'erros.csv', mimeType: 'text/csv', buffer: Buffer.from(csv, 'utf-8') })
    await dialog.getByRole('textbox', { name: /^Nome/ }).fill(`CSV ${tag}`)
    await dialog.getByLabel('Início').fill('15/11/2099')
    await dialog.getByLabel('Término').fill('16/11/2099')
    await dialog.getByRole('button', { name: 'Verificar planilha' }).click()

    const errors = dialog.getByRole('region', { name: 'Erros' })
    await expect(errors).toBeVisible()
    await expect(errors.getByRole('cell', { name: 'Sexo', exact: true })).toBeVisible()
    await expect(errors.getByRole('cell', { name: 'Parceiro(a)', exact: true })).toBeVisible()
    await expect(dialog.getByRole('button', { name: 'Importar torneio' })).toHaveCount(0)
  })

  test('modelo em CSV preenchido por cima dos exemplos cria o torneio', async ({ page }) => {
    const dialog = await openDialog(page)
    const downloadPromise = page.waitForEvent('download')
    await dialog.getByRole('link', { name: 'Baixar modelo (.csv)' }).click()
    const download = await downloadPromise
    const tag = uniqueTag()
    const filled = readFileSync((await download.path())!, 'utf-8').replaceAll('Exemplo ', `T${tag} `)

    await dialog.locator('input[type="file"]').setInputFiles({ name: 'preenchido.csv', mimeType: 'text/csv', buffer: Buffer.from(filled, 'utf-8') })
    await dialog.getByRole('textbox', { name: /^Nome/ }).fill(`Via CSV ${tag}`)
    await dialog.getByLabel('Início').fill('15/11/2099')
    await dialog.getByLabel('Término').fill('16/11/2099')
    await dialog.getByRole('button', { name: 'Verificar planilha' }).click()
    await expect(dialog.getByText('Planilha válida')).toBeVisible()
    await dialog.getByRole('button', { name: 'Importar torneio' }).click()
    await expect(page).toHaveURL(/\/admin\/tournaments\/[0-9a-f-]{36}$/)
  })

  test('planilha consolidada (Mod/cat., clube no nome) é lida, verificada e importada', async ({ page }) => {
    const tag = uniqueTag()
    const csv = [
      'Mod/cat.;RK;Nome 1;Nome 2;Entidade',
      `SMA;1;Cons Um ${tag} 04 (CLUBE ${tag});;`,
      `SFA;;Cons Dois ${tag} (CLUBE ${tag});;`,
      `DFSB ??;;Cons Tres ${tag} (CLUBE ${tag});Cons Quatro ${tag} (CLUBE ${tag});`,
      `DXB;;Cons Tres ${tag};Cons Um ${tag};CLUBE ${tag}`, // mista: sexo completado pelas outras categorias
      `DF/DX;;Cons Cinco ${tag};Cons Seis ${tag};CLUBE ${tag}`, // ambíguo: ignorada com aviso
    ].join(String.fromCharCode(13, 10))
    const dialog = await openDialog(page)
    await dialog.locator('input[type="file"]').setInputFiles({ name: 'consolidada.csv', mimeType: 'text/csv', buffer: Buffer.from(csv, 'utf-8') })
    await expect(dialog.getByText(/^Planilha consolidada \(aba/)).toBeVisible()
    await expect(dialog.getByText(/Linhas ignoradas por categoria não reconhecida/)).toBeVisible()
    await dialog.getByLabel('Início').fill('15/11/2099')
    await dialog.getByLabel('Término').fill('16/11/2099')
    await dialog.getByRole('button', { name: 'Verificar planilha' }).click()
    await expect(dialog.getByText('Planilha válida')).toBeVisible()
    await dialog.getByRole('button', { name: 'Importar torneio' }).click()
    await expect(page).toHaveURL(/\/admin\/tournaments\/[0-9a-f-]{36}$/)
  })

  for (const theme of THEMES) {
    test(`diálogo com relatório sem violações de acessibilidade (${theme})`, async ({ page }) => {
      await useTheme(page, theme)
      const dialog = await openDialog(page)
      const csv = 'Categoria;Atleta;Sexo;Disciplina\r\nA;Pessoa Teste;F;Simples Masculino\r\n'
      await dialog.locator('input[type="file"]').setInputFiles({ name: 'a.csv', mimeType: 'text/csv', buffer: Buffer.from(csv, 'utf-8') })
      await dialog.getByRole('textbox', { name: /^Nome/ }).fill('Torneio A11y')
      await dialog.getByLabel('Início').fill('15/11/2099')
      await dialog.getByLabel('Término').fill('16/11/2099')
      await dialog.getByRole('button', { name: 'Verificar planilha' }).click()
      await expect(dialog.getByRole('region', { name: 'Erros' })).toBeVisible()
      await settle(page)
      await expectNoViolations(page, `importar planilha [${theme}]`)
    })
  }
})

test.describe('importar para um torneio já criado', () => {
  test('a planilha entra no torneio: categoria existente recebe inscrições e a nova é criada com 15 pontos', async ({ page }) => {
    const tag = uniqueTag()
    const t = await createTournament({ status: 'registration_open', name: `Destino ${tag}` })
    const existing = await createCategory(t.id, { name: 'Simples Masculino A', discipline: 'MS', drawType: 'round_robin' })
    const [already] = await createAthletes(1, { gender: 'M', prefix: `Ja ${tag}` })
    await registerApproved(existing.id, [already!])

    const csv = [
      'Categoria;Atleta;Parceiro(a);Sexo;Sexo do parceiro(a);Clube;Disciplina;Formato;Máx. inscrições;Pontuação',
      `Simples Masculino A;Um ${tag};;M;;Clube ${tag};;;;`,
      `Simples Masculino A;Dois ${tag};;M;;Clube ${tag};;;;`,
      `Duplas Mistas B;Tres ${tag};Quatro ${tag};M;F;Clube ${tag};Misto;Grupos + eliminatória;;15`,
      `Exemplo Simples Masculino A;Exemplo Carlos Almeida;;M;;;;;;`,
    ].join('\r\n')

    await page.goto(`${PROFILE_PATH}/admin/tournaments/${t.id}`)
    await page.getByRole('button', { name: 'Importar planilha' }).click()
    const dialog = page.getByRole('dialog', { name: 'Importar inscrições por planilha' })
    await expect(dialog.getByRole('textbox', { name: /^Nome/ })).toHaveCount(0) // sem dados do torneio
    await dialog.locator('input[type="file"]').setInputFiles({ name: 'inscritos.csv', mimeType: 'text/csv', buffer: Buffer.from(csv, 'utf-8') })
    await expect(dialog.getByText('1 linha de exemplo ignorada.')).toBeVisible()
    await dialog.getByRole('button', { name: 'Verificar planilha' }).click()
    await expect(dialog.getByText('Planilha válida')).toBeVisible()
    await expect(dialog.getByText('1 nova, 1 já existente')).toBeVisible()
    await dialog.getByRole('button', { name: 'Importar inscrições' }).click()
    await expect(dialog).toBeHidden()

    const cats = await api.get<{ id: string; name: string; drawType: string; pointsPerSet: number }[]>(`/tournaments/${t.id}/categories`)
    expect(cats).toHaveLength(2)
    const mixed = cats.find((c) => c.name === 'Duplas Mistas B')!
    expect(mixed).toMatchObject({ drawType: 'group_then_elimination', pointsPerSet: 15 })
    const regs = await api.get<unknown[]>(`/tournaments/categories/${existing.id}/registrations`)
    expect(regs).toHaveLength(3)
    await expect(page.getByText('Dois ' + tag).first()).toBeVisible()
  })

  test('API: atleta já inscrito, categoria sorteada e torneio em andamento são recusados', async () => {
    const tag = uniqueTag()
    const t = await createTournament({ status: 'registration_open', name: `Recusa ${tag}` })
    const open = await createCategory(t.id, { name: 'Aberta', discipline: 'MS' })
    const drawn = await createCategory(t.id, { name: 'Sorteada', discipline: 'MS' })
    const people = await createAthletes(3, { gender: 'M', prefix: `Rec ${tag}` })
    await registerApproved(open.id, [people[0]!])
    await registerApproved(drawn.id, [people[1]!, people[2]!])
    await generateDraw(drawn.id)

    const r = await apiCall<Report>('POST', `/tournaments/${t.id}/import`, {
      dryRun: true,
      categories: [],
      entries: [
        { row: 2, category: 'Aberta', athlete: people[0]!.name },
        { row: 3, category: 'Sorteada', athlete: `Novo ${tag} Cinco`, gender: 'M' },
      ],
    })
    expect(r.status).toBe(200)
    expect(r.body.ok).toBe(false)
    expect(r.body.errors.map((e) => e.row).sort()).toEqual([2, 3])

    await transition(t.id, 'registration_closed')
    await transition(t.id, 'in_progress')
    const locked = await apiCall('POST', `/tournaments/${t.id}/import`, { dryRun: true, categories: [], entries: [] })
    expect(locked.status).toBe(409)
  })
})
