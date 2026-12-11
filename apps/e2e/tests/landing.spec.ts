import { expect, test, type Page } from '@playwright/test'
import { PROFILE_PATH } from '../support/env.js'
import { createAthlete, createTenant, createTournament, uniqueTag } from '../support/factories.js'

// Landing page (docs/PLANO_LANDING.md, L1): cartão em "/" e navegação de volta pelo portal público.

test('"/" mostra o cartão com as duas opções', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { level: 1, name: 'Badminton do sorteio ao pódio' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Sou atleta · quero ver resultados' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Acesso para membros BirdieAtlas' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'ou conheça o BirdieAtlas' })).toBeVisible()
})

test('o botão de membros leva à lista de perfis', async ({ page }) => {
  // A flutuação do cartão (A2) impede o Playwright de ver o botão "estável"; sem movimento ele clica.
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/')
  await page.getByRole('link', { name: 'Acesso para membros BirdieAtlas' }).click()
  await expect(page.getByRole('heading', { level: 2, name: 'Escolha um perfil' })).toBeFocused()
  await expect(page.locator(`ul a[href="${PROFILE_PATH}"]`)).toBeVisible()
})

test('"ou conheça" leva o foco ao título do primeiro bloco', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('link', { name: 'ou conheça o BirdieAtlas' }).click()
  await expect(page.getByRole('heading', { level: 2, name: 'Torneios de badminton, do sorteio ao pódio.' })).toBeFocused()
})

test('a landing apresenta como funciona: recursos com exemplos, passos e chamada final', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/')
  for (const name of ['O que consegue fazer', 'Como é feito', 'Pronto para o próximo torneio?']) {
    await expect(page.getByRole('heading', { level: 2, name })).toBeVisible()
  }
  await expect(page.getByRole('img', { name: /Exemplo de chave/ })).toBeVisible()
  await expect(page.getByRole('img', { name: /Exemplo de placar ao vivo/ })).toBeVisible()
  await expect(page.getByRole('img', { name: /Exemplo de ranking/ })).toBeVisible()
  await expect(page.getByRole('listitem').filter({ hasText: 'Sorteie e publique' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Ver um perfil de exemplo' })).toHaveAttribute('href', /\/p\/[^/]+$/)
})

test('no portal, a seta volta à "/" e o logo vai à home do perfil', async ({ page }) => {
  await page.goto(`${PROFILE_PATH}/ranking`)
  await page.getByRole('link', { name: 'BirdieAtlas', exact: true }).click()
  await expect(page).toHaveURL(new RegExp(`${PROFILE_PATH}$`))
  await page.getByRole('link', { name: 'Voltar à página inicial do BirdieAtlas' }).click()
  await expect(page).toHaveURL(/\/$/)
  await expect(page.getByRole('heading', { level: 1, name: 'Badminton do sorteio ao pódio' })).toBeVisible()
})

test('o telão não tem a seta de volta', async ({ page }) => {
  const tournament = await createTournament({ name: `Telão Landing ${Date.now().toString(36)}`, status: 'in_progress' })
  const response = await page.goto(`${PROFILE_PATH}/telao/${tournament.slug}`)
  expect(response?.status()).toBe(200)
  await expect(page.getByRole('heading', { level: 1, name: tournament.name })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Voltar à página inicial do BirdieAtlas' })).toHaveCount(0)
})

test.describe('movimento reduzido', () => {
  test.use({ reducedMotion: 'reduce' })

  test('o cartão não flutua', async ({ page }) => {
    await page.goto('/')
    await expect(page.getByRole('heading', { level: 1, name: 'Badminton do sorteio ao pódio' })).toBeVisible()
    await page.waitForTimeout(1000)
    expect(await page.locator('#cartao > div').evaluate((el) => getComputedStyle(el).transform)).toBe('none')
  })
})

// Fatia L2: caminho "Sou atleta" (docs/PLANO_LANDING.md, 5.2 e 5.4).
// A flutuação do cartão (A2) impede o Playwright de ver o botão "estável"; sem movimento ele clica.
test.describe('caminho "Sou atleta"', () => {
  test.use({ reducedMotion: 'reduce' })

  const page1 = (data: unknown[]) => ({ data, pagination: { page: 1, pageSize: 100, total: data.length, totalPages: 1 } })
  const openAthletePath = async (page: Page) => {
    await page.goto('/')
    await page.getByRole('button', { name: 'Sou atleta · quero ver resultados' }).click()
  }

  test('busca o atleta e chega ao perfil dele em 1 clique', async ({ page }) => {
    const athlete = await createAthlete({ name: `Landing Busca ${uniqueTag()}` })
    await openAthletePath(page)
    await expect(page.getByRole('button', { name: /voltar/ })).toBeFocused()
    await page.getByLabel('Buscar atleta ou código').fill(athlete.name)
    await page.getByRole('button', { name: 'Buscar', exact: true }).click()
    await page.getByRole('link', { name: new RegExp(athlete.name) }).click()
    await expect(page).toHaveURL(new RegExp(`${PROFILE_PATH}/a/${athlete.id}$`))
  })

  test('busca curta demais pede mais letras', async ({ page }) => {
    await openAthletePath(page)
    await page.getByLabel('Buscar atleta ou código').fill('a')
    await page.getByRole('button', { name: 'Buscar', exact: true }).click()
    await expect(page.getByText('Digite ao menos 2 letras.')).toBeVisible()
  })

  // Os perfis chegam do servidor (a raiz já os carrega); o fetch do navegador só roda em "Tentar de novo".
  const profileLinks = (page: Page) => page.locator('#cartao a[href^="/p/"]:not([href*="/a/"]):not([href*="/t/"])')

  test('lista os perfis, e cada um leva à home do perfil', async ({ page }) => {
    await openAthletePath(page)
    const more = page.getByRole('button', { name: /Ver todos/ })
    if (await more.count()) await more.click()
    await expect(page.locator(`#cartao a[href="${PROFILE_PATH}"]`)).toBeVisible()
  })

  test('mais de 6 perfis: mostra 6 e "Ver todos" expande', async ({ page }) => {
    for (let i = 0; i < 7; i++) await createTenant()
    await openAthletePath(page)
    await expect(profileLinks(page)).toHaveCount(6)
    await page.getByRole('button', { name: /Ver todos \(\d+\)/ }).click()
    expect(await profileLinks(page).count()).toBeGreaterThan(6)
    await page.getByRole('button', { name: 'Ver menos' }).click()
    await expect(profileLinks(page)).toHaveCount(6)
  })

  test('carregando a busca: esqueleto e aviso "Buscando…" sem travar a tela', async ({ page }) => {
    await page.route(/\/athletes\/search/, () => new Promise(() => undefined))
    await openAthletePath(page)
    await page.getByLabel('Buscar atleta ou código').fill('Silva')
    await page.getByRole('button', { name: 'Buscar', exact: true }).click()
    await expect(page.locator('#cartao [aria-live="polite"]').filter({ hasText: 'Buscando…' })).toHaveCount(1)
    await expect(page.getByRole('button', { name: 'Buscar', exact: true })).toBeDisabled()
  })

  test('erro da busca: 4xx mostra a mensagem da API, 5xx a genérica, e "Tentar de novo" recupera', async ({ page }) => {
    await openAthletePath(page)
    await page.route(/\/athletes\/search/, (route) => route.fulfill({ status: 422, json: { error: 'Termo inválido.' } }))
    await page.getByLabel('Buscar atleta ou código').fill('Zzqxwv')
    await page.getByRole('button', { name: 'Buscar', exact: true }).click()
    await expect(page.locator('#cartao').getByRole('alert')).toHaveText('Termo inválido.')

    await page.unroute(/\/athletes\/search/)
    await page.route(/\/athletes\/search/, (route) => route.fulfill({ status: 500, json: { error: 'detalhe interno' } }))
    await page.getByRole('button', { name: 'Tentar de novo' }).click()
    await expect(page.locator('#cartao').getByRole('alert')).toHaveText('Não foi possível buscar agora.')

    await page.unroute(/\/athletes\/search/)
    await page.getByRole('button', { name: 'Tentar de novo' }).click()
    await expect(page.getByText('Nenhum atleta encontrado. Confira a grafia')).toBeVisible()
    await expect(page.getByRole('link', { name: 'Ver atletas e clubes no perfil' })).toBeVisible()
  })

  test('"Ao vivo agora" só aparece com partida atualizada nas últimas 2 h', async ({ page }) => {
    const running = [{ id: 'tour1', slug: 'copa-viva', name: 'Copa Viva', status: 'in_progress' }]
    const matchAt = (ms: number) => [{ matchId: 'm1', updatedAt: new Date(Date.now() - ms).toISOString() }]
    const LIVE = /\/tournaments\/tour1\/live\/matches/
    await page.route(/\/tournaments\?.*status=in_progress/, (route) => route.fulfill({ json: page1(running) }))
    await page.route(LIVE, (route) => route.fulfill({ json: matchAt(60_000) }))
    await openAthletePath(page)
    await expect(page.getByRole('link', { name: /Ao vivo agora/ })).toHaveAttribute('href', /\/t\/copa-viva$/)
    await expect(page.getByRole('link', { name: /Ao vivo agora/ })).toContainText('Copa Viva')

    await page.unroute(LIVE)
    await page.route(LIVE, (route) => route.fulfill({ json: matchAt(3 * 60 * 60 * 1000) }))
    const answered = page.waitForResponse(LIVE)
    await page.reload()
    // A escolha guardada reabre o caminho; a partida parada não gera atalho (e o filtro precisa ter rodado).
    await answered
    await expect(page.locator(`#cartao a[href="${PROFILE_PATH}"], #cartao button[aria-expanded]`).first()).toBeVisible()
    await expect(page.getByRole('link', { name: /Ao vivo agora/ })).toHaveCount(0)
  })

  test('a escolha é lembrada após recarregar e "voltar" a apaga', async ({ page }) => {
    await openAthletePath(page)
    expect(await page.evaluate(() => localStorage.getItem('birdie_landing_choice'))).toBe('athlete')
    await page.reload()
    await expect(page.getByRole('button', { name: /voltar/ })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Sou atleta · quero ver resultados' })).toHaveCount(0)

    await page.getByRole('button', { name: /voltar/ }).click()
    await expect(page.getByRole('button', { name: 'Sou atleta · quero ver resultados' })).toBeFocused()
    expect(await page.evaluate(() => localStorage.getItem('birdie_landing_choice'))).toBeNull()
    await page.reload()
    await expect(page.getByRole('button', { name: 'Sou atleta · quero ver resultados' })).toBeVisible()
  })

  test('a troca é anunciada em uma região aria-live', async ({ page }) => {
    await openAthletePath(page)
    await expect(page.locator('#cartao [aria-live="polite"]').first()).toHaveText('Resultados')
  })
})
