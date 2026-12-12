import { expect, test, type Page } from '@playwright/test'
import { PROFILE_PATH } from '../support/env.js'
import { expandProfileList } from '../support/landing.js'
import { createAthlete, createTenant, createTournament, uniqueTag } from '../support/factories.js'

// Mesmo valor de STALE_MS em apps/web/src/lib/landing.ts: o e2e roda em CommonJS e não importa código do web.
const STALE_MS = 60_000

// Landing page (docs/PLANO_LANDING.md, L1): cartão em "/" e navegação de volta pelo portal público.

test('"/" mostra o cartão com as duas opções', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { level: 1, name: 'Badminton do sorteio ao pódio' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Sou atleta · quero ver resultados' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Acesso para membros BirdieAtlas' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'ou conheça o BirdieAtlas' })).toBeVisible()
})

test('"/" declara a imagem Open Graph e a rota devolve um PNG', async ({ page, request }) => {
  await page.goto('/')
  const og = await page.locator('meta[property="og:image"]').getAttribute('content')
  expect(og).toBeTruthy()
  await expect(page.locator('meta[name="twitter:card"]')).toHaveAttribute('content', 'summary_large_image')
  const res = await request.get(new URL(og!).pathname)
  expect(res.status()).toBe(200)
  expect(res.headers()['content-type']).toContain('image/png')
})

test.describe('hidratação com movimento reduzido', () => {
  test.use({ reducedMotion: 'reduce' })

  // O servidor não conhece a preferência; ler `prefers-reduced-motion` no primeiro render gera texto diferente e o React acusa erro de hidratação (#418).
  test('"/" hidrata sem erro de console', async ({ page }) => {
    const errors: string[] = []
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text())
    })
    page.on('pageerror', (err) => errors.push(err.message))
    await page.goto('/')
    await expect(page.getByRole('img', { name: /Exemplo de placar ao vivo/ })).toBeVisible()
    await page.waitForLoadState('networkidle')
    expect(errors).toEqual([])
  })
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

// A4 e A5 em CSS (docs/PLANO_LANDING.md, 7.3): blocos abaixo da dobra sobem ao entrar na tela; nada some sem JS nem com movimento reduzido.
test.describe('revelar ao rolar', () => {
  test.describe('com movimento', () => {
    test.use({ reducedMotion: 'no-preference' })

    test('o bloco começa escondido abaixo da dobra e fica visível depois de rolar', async ({ page }) => {
      const fail = watchHydration(page)
      await page.goto('/')
      const final = page.locator('.ba-reveal').filter({ hasText: 'Pronto para o próximo torneio?' })
      await expect(final).toHaveAttribute('data-reveal', 'hidden')
      await expect(final).toHaveCSS('opacity', '0')
      await final.scrollIntoViewIfNeeded()
      await expect(final).toHaveAttribute('data-reveal', 'shown')
      await expect(final).toHaveCSS('opacity', '1')
      await expect(final).toHaveCSS('transform', 'none')
      expect(fail()).toEqual([])
    })

    test('os passos de "Como é feito" acendem depois de rolar', async ({ page }) => {
      await page.goto('/')
      const steps = page.locator('ol.ba-stagger')
      await expect(steps).toHaveAttribute('data-reveal', 'hidden')
      await steps.scrollIntoViewIfNeeded()
      await expect(steps.getByRole('listitem').last()).toHaveCSS('opacity', '1')
    })
  })

  test.describe('movimento reduzido', () => {
    test.use({ reducedMotion: 'reduce' })

    test('nada é escondido', async ({ page }) => {
      await page.goto('/')
      await expect(page.locator('[data-reveal]')).toHaveCount(0)
      await expect(page.locator('.ba-reveal').filter({ hasText: 'Pronto para o próximo torneio?' })).toHaveCSS('opacity', '1')
    })
  })

  test.describe('sem JavaScript', () => {
    test.use({ javaScriptEnabled: false })

    test('o texto dos blocos continua legível', async ({ page }) => {
      await page.goto('/')
      await expect(page.locator('[data-reveal]')).toHaveCount(0)
      for (const name of ['O que consegue fazer', 'Como é feito', 'Pronto para o próximo torneio?']) {
        await expect(page.getByRole('heading', { level: 2, name })).toBeVisible()
      }
      await expect(page.locator('.ba-reveal').filter({ hasText: 'Pronto para o próximo torneio?' })).toHaveCSS('opacity', '1')
      await expect(page.getByRole('listitem').filter({ hasText: 'Sorteie e publique' })).toHaveCSS('opacity', '1')
    })
  })
})

// Fatia L5: vídeos curtos (docs/PLANO_LANDING.md, 8.3). As capas vêm de um PNG mínimo, para o teste não depender dos arquivos gravados.
const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==', 'base64')
async function mockCovers(page: Page) {
  await page.route('**/landing/*.webp', (route) => route.fulfill({ contentType: 'image/png', body: PIXEL }))
}

// React 19 reporta o erro #418 de hidratação como pageerror (não como console.error); escuta os dois.
function watchHydration(page: Page) {
  const errors: string[] = []
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
  page.on('pageerror', (e) => errors.push(e.message))
  return () => errors.filter((e) => /418|hydrat/i.test(e))
}

const FLUXO = 'Demonstração: criar a categoria, sortear e publicar a chave'

test.describe('vídeos da landing', () => {
  test('com movimento: o vídeo existe, não pré-carrega e tem o botão "Pausar"', async ({ page }) => {
    const hydrationErrors = watchHydration(page)
    await mockCovers(page)
    await page.goto('/')
    const video = page.getByLabel(FLUXO, { exact: true })
    await expect(video).toHaveAttribute('preload', 'none')
    await expect(video).toHaveJSProperty('muted', true)
    await expect(video).toHaveJSProperty('loop', true)
    await expect(page.getByRole('button', { name: /^(Pausar|Reproduzir) Demonstração/ }).first()).toBeVisible()
    expect(hydrationErrors()).toEqual([])
  })

  test('nenhum vídeo é baixado antes de rolar; toca só visível e pausa ao sair', async ({ page }) => {
    const media: string[] = []
    page.on('request', (r) => /\/landing\/[^/]+\.(webm|mp4)(\?|$)/.test(r.url()) && media.push(r.url()))
    await mockCovers(page)
    await page.goto('/')
    await expect(page.getByRole('heading', { level: 1, name: 'Badminton do sorteio ao pódio' })).toBeVisible()
    await page.waitForLoadState('networkidle')
    expect(media).toEqual([])

    const video = page.getByLabel(FLUXO, { exact: true })
    await video.scrollIntoViewIfNeeded()
    await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.paused)).toBe(false)
    expect(media.length).toBeGreaterThan(0)

    await page.evaluate(() => window.scrollTo(0, 0))
    await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.paused)).toBe(true)
  })

  test('o botão alterna "Pausar" e "Reproduzir" pelo teclado, sem perder o foco', async ({ page }) => {
    await mockCovers(page)
    await page.goto('/')
    const video = page.getByLabel(FLUXO, { exact: true })
    await video.scrollIntoViewIfNeeded()
    await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.paused)).toBe(false)

    const pause = page.getByRole('button', { name: `Pausar ${FLUXO}` })
    await pause.focus()
    await page.keyboard.press('Enter')
    await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.paused)).toBe(true)
    const play = page.getByRole('button', { name: `Reproduzir ${FLUXO}` })
    await expect(play).toBeFocused()
    await page.keyboard.press('Space')
    await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.paused)).toBe(false)
    await expect(page.getByRole('button', { name: `Pausar ${FLUXO}` })).toBeFocused()
  })

  test('o botão fica fora do quadro do vídeo e a legenda "Exemplo com dados fictícios" aparece no fluxo', async ({ page }) => {
    await mockCovers(page)
    await page.goto('/')
    const video = page.getByLabel(FLUXO, { exact: true })
    await video.scrollIntoViewIfNeeded()
    const button = page.getByRole('button', { name: new RegExp(`^(Pausar|Reproduzir) ${FLUXO}$`) })
    const [v, b] = await Promise.all([video.boundingBox(), button.boundingBox()])
    expect(b!.y).toBeGreaterThanOrEqual(v!.y + v!.height)
    expect(b!.height).toBeGreaterThanOrEqual(44)
    const block = page.locator('section').filter({ has: video })
    await expect(block.getByText('Exemplo com dados fictícios')).toBeVisible()
    await expect(block.getByText('Vídeo indisponível')).toHaveCount(0)
  })

  test('falha do vídeo: mantém a capa e avisa "Vídeo indisponível" sem o botão', async ({ page }) => {
    await mockCovers(page)
    await page.route(/\/landing\/[^/]+\.(webm|mp4)(\?|$)/, (route) => route.abort())
    await page.goto('/')
    const video = page.getByLabel(FLUXO, { exact: true })
    await video.scrollIntoViewIfNeeded()
    await expect(page.getByText('Exemplo com dados fictícios · Vídeo indisponível').first()).toBeVisible()
    await expect(video).toBeVisible()
    await expect(page.getByRole('button', { name: new RegExp(`^(Pausar|Reproduzir) ${FLUXO}$`) })).toHaveCount(0)
  })

  test.describe('movimento reduzido', () => {
    test.use({ reducedMotion: 'reduce' })

    test('mostra a capa e o botão "Reproduzir", sem loop e sem tocar sozinho', async ({ page }) => {
      const hydrationErrors = watchHydration(page)
      await mockCovers(page)
      await page.goto('/')
      const video = page.getByLabel(FLUXO, { exact: true })
      await video.scrollIntoViewIfNeeded()
      await expect(video).toHaveJSProperty('loop', false)
      await expect(video).toHaveJSProperty('paused', true)
      await expect(page.getByRole('button', { name: `Reproduzir ${FLUXO}` })).toBeVisible()
      expect(hydrationErrors()).toEqual([])
    })
  })

  test('sem capa: o bloco mostra só o texto, sem vídeo, e o pódio volta à demonstração', async ({ page }) => {
    await page.route('**/landing/*.webp', (route) => route.abort())
    await page.goto('/')
    await expect(page.getByRole('heading', { level: 2, name: 'Torneios de badminton, do sorteio ao pódio.' })).toBeVisible()
    await expect(page.locator('video')).toHaveCount(0)
    await expect(page.getByRole('img', { name: /Exemplo de imagem de pódio/ })).toBeVisible()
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
    await expandProfileList(page)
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

// Fatia L3: caminho "Acesso para membros" (docs/PLANO_LANDING.md, 5.3 e 5.4) e "Área do organizador" do rodapé.
test.describe('caminho "Acesso para membros"', () => {
  test.use({ reducedMotion: 'reduce' })

  const MEMBER = 'Acesso para membros BirdieAtlas'
  const openMemberPath = async (page: Page) => {
    await page.goto('/')
    await page.getByRole('button', { name: MEMBER }).click()
  }

  test('escolhe o perfil e chega à tela de PIN do admin dele', async ({ page }) => {
    const tenant = await createTenant()
    await openMemberPath(page)
    await expect(page.getByRole('button', { name: /voltar/ })).toBeFocused()
    await expect(page.getByText('Escolha o seu perfil para entrar no painel.')).toBeVisible()
    await expandProfileList(page)
    await page.getByRole('link', { name: new RegExp(tenant.name) }).click()
    await expect(page).toHaveURL(new RegExp(`/p/${tenant.slug}/admin$`))
    // Só o admin daquele perfil mostra o nome dele no cabeçalho do painel.
    await expect(page.getByText(tenant.name, { exact: true })).toBeVisible()
  })

  test('com PIN na API, o link do perfil leva à tela de PIN dele', async ({ page }) => {
    const tenant = await createTenant()
    await page.route(/\/admin\/session$/, (route) => route.fulfill({ json: { pinRequired: true, admin: false } }))
    await openMemberPath(page)
    await expandProfileList(page)
    await page.getByRole('link', { name: new RegExp(tenant.name) }).click()
    await expect(page.getByRole('heading', { name: 'Entrar como admin' })).toBeVisible()
    await expect(page.getByText(`Perfil: ${tenant.name}`)).toBeVisible()
    await expect(page.getByLabel('PIN de admin')).toBeVisible()
  })

  test('"Criar perfil" no fim do cartão abre o diálogo', async ({ page }) => {
    await openMemberPath(page)
    await page.locator('#cartao').getByRole('button', { name: 'Criar perfil' }).click()
    await expect(page.getByRole('dialog', { name: 'Criar perfil' })).toBeVisible()
  })

  test('a escolha "member" é lembrada e "voltar" a apaga', async ({ page }) => {
    await openMemberPath(page)
    expect(await page.evaluate(() => localStorage.getItem('birdie_landing_choice'))).toBe('member')
    await expect(page.locator('#cartao [aria-live="polite"]').first()).toHaveText('Acesso para membros')
    await page.reload()
    await expect(page.getByRole('button', { name: /voltar/ })).toBeVisible()
    await expect(page.getByRole('button', { name: MEMBER })).toHaveCount(0)

    await page.getByRole('button', { name: /voltar/ }).click()
    await expect(page.getByRole('button', { name: MEMBER })).toBeFocused()
    expect(await page.evaluate(() => localStorage.getItem('birdie_landing_choice'))).toBeNull()
  })

  // Os perfis chegam do servidor e ficam "frescos" por 60 s; adiantar o relógio faz o cartão consultá-los de novo no navegador, onde dá para simular a API.
  const openWithStaleProfiles = async (page: Page) => {
    await page.clock.install()
    await page.goto('/')
    // A consulta nasce ao abrir o caminho; só depois de criada ela envelhece.
    await page.getByRole('button', { name: MEMBER }).click()
    await page.getByRole('button', { name: /voltar/ }).click()
    await page.clock.fastForward(STALE_MS + 1_000)
    await page.getByRole('button', { name: MEMBER }).click()
  }

  test('perfis com erro: mostra o aviso e "Tentar de novo" recupera', async ({ page }) => {
    await page.route(/\/tenants\?/, (route) => route.fulfill({ status: 500, json: { error: 'detalhe interno' } }))
    await openWithStaleProfiles(page)
    await expect(page.locator('#cartao').getByRole('alert')).toHaveText('Não foi possível carregar os perfis.')
    await page.unroute(/\/tenants\?/)
    await page.getByRole('button', { name: 'Tentar de novo' }).click()
    await expect(page.locator('#cartao').getByRole('alert')).toHaveCount(0)
    await expect(page.locator(`#cartao a[href="${PROFILE_PATH}/admin"]`)).toBeVisible()
  })

  test('sem perfis: aviso de vazio e "Criar perfil" continua disponível', async ({ page }) => {
    await page.route(/\/tenants\?/, (route) => route.fulfill({ json: { data: [], pagination: { page: 1, pageSize: 100, total: 0, totalPages: 0 } } }))
    await openWithStaleProfiles(page)
    await expect(page.getByText('Nenhum perfil publicado ainda.')).toBeVisible()
    await expect(page.locator('#cartao').getByRole('button', { name: 'Criar perfil' })).toBeVisible()
  })

  test.describe('sem JavaScript', () => {
    test.use({ javaScriptEnabled: false })

    test('o cartão lista os perfis com link para o admin de cada um', async ({ page }) => {
      await page.goto('/')
      await expect(page.locator(`#cartao a[href="${PROFILE_PATH}/admin"]`)).toBeVisible()
    })
  })

  test('rodapé: "Área do organizador" abre o caminho de membros e rola até o cartão', async ({ page }) => {
    await page.goto('/')
    await page.getByRole('link', { name: 'Área do organizador' }).click()
    await expect(page.getByRole('button', { name: /voltar/ })).toBeFocused()
    await expect(page.getByText('Escolha o seu perfil para entrar no painel.')).toBeInViewport()
    expect(await page.evaluate(() => localStorage.getItem('birdie_landing_choice'))).toBe('member')
  })
})

// Guia "Como usar o modo público" (docs/PLANO_LANDING.md, 5.2.1).
test.describe('guia do modo público', () => {
  test.use({ reducedMotion: 'reduce' })

  const GUIDE = 'Como usar o modo público'
  const TABS = ['Buscar um atleta', 'Ver a chave e os jogos', 'Acompanhar ao vivo', 'Ranking e pódio']
  const open = async (page: Page) => {
    await page.goto('/')
    await page.getByRole('button', { name: 'Sou atleta · quero ver resultados' }).click()
  }

  test('ao abrir "Sou atleta" aparece o guia com as quatro abas', async ({ page }) => {
    await expect(page.getByRole('heading', { name: GUIDE })).toHaveCount(0)
    await open(page)
    await expect(page.getByRole('heading', { level: 2, name: GUIDE })).toBeVisible()
    for (const name of TABS) await expect(page.getByRole('tab', { name, exact: true })).toBeVisible()
    await expect(page.getByRole('tab', { name: TABS[0], exact: true })).toHaveAttribute('aria-selected', 'true')
    await expect(page.getByText('Procure pelo nome ou pelo código do atleta')).toBeVisible()
  })

  test('em desktop as abas trocam por teclado e só o vídeo da aba ativa é requisitado', async ({ page }) => {
    const covers: string[] = []
    page.on('request', (r) => {
      const m = /\/landing\/(publico-[^.]+)\./.exec(r.url())
      if (m) covers.push(m[1]!)
    })
    await mockCovers(page)
    await open(page)
    await expect(page.getByLabel('Demonstração: buscar um atleta pelo nome', { exact: true })).toBeVisible()
    await page.getByRole('tab', { name: TABS[0], exact: true }).focus()
    await page.keyboard.press('ArrowRight')
    await expect(page.getByRole('tab', { name: TABS[1], exact: true })).toHaveAttribute('aria-selected', 'true')
    await expect(page.getByText('Abra um torneio para ver a chave')).toBeVisible()
    await expect(page.getByLabel('Demonstração: abrir a chave e os jogos de um torneio', { exact: true })).toBeVisible()
    await expect(page.getByRole('tabpanel').locator('video')).toHaveCount(1)
    expect(new Set(covers)).toEqual(new Set(['publico-busca', 'publico-chave']))
    await page.keyboard.press('End')
    await expect(page.getByRole('tab', { name: TABS[3], exact: true })).toHaveAttribute('aria-selected', 'true')
    await expect(page.getByRole('tabpanel').locator('video')).toHaveCount(0)
    await expect(page.getByRole('tabpanel').getByRole('img', { name: /Exemplo de ranking/ })).toBeVisible()
  })

  test('em 375 px nenhum vídeo é requisitado e a aba mostra a demonstração animada', async ({ page }) => {
    const media: string[] = []
    page.on('request', (r) => /\/landing\/publico-[^/]+\.(webm|mp4|webp)(\?|$)/.test(r.url()) && media.push(r.url()))
    await mockCovers(page)
    await page.setViewportSize({ width: 375, height: 812 })
    await open(page)
    await expect(page.getByRole('tabpanel').getByRole('img', { name: /Exemplo de busca/ })).toBeVisible()
    await page.getByRole('tab', { name: TABS[1], exact: true }).click()
    await expect(page.getByRole('tabpanel').getByRole('img', { name: /Exemplo de chave/ })).toBeVisible()
    await page.getByRole('tab', { name: TABS[2], exact: true }).click()
    await expect(page.getByRole('tabpanel').getByRole('img', { name: /Exemplo de placar/ })).toBeVisible()
    await expect(page.getByRole('tabpanel').locator('video')).toHaveCount(0)
    expect(media).toEqual([])
  })

  test('sem os arquivos de vídeo cada aba cai na demonstração animada', async ({ page }) => {
    await page.route('**/landing/publico-*.webp', (route) => route.abort())
    await open(page)
    await expect(page.getByRole('tabpanel').getByRole('img', { name: /Exemplo de busca/ })).toBeVisible()
    await page.getByRole('tab', { name: TABS[1], exact: true }).click()
    await expect(page.getByRole('tabpanel').getByRole('img', { name: /Exemplo de chave/ })).toBeVisible()
    await page.getByRole('tab', { name: TABS[2], exact: true }).click()
    await expect(page.getByRole('tabpanel').getByRole('img', { name: /Exemplo de placar/ })).toBeVisible()
    await expect(page.getByRole('tabpanel').locator('video')).toHaveCount(0)
  })

  test('"← voltar" remove o guia e o estado inicial não o mostra', async ({ page }) => {
    await open(page)
    await expect(page.getByRole('heading', { name: GUIDE })).toBeVisible()
    await page.getByRole('button', { name: /voltar/ }).click()
    await expect(page.getByRole('heading', { name: GUIDE })).toHaveCount(0)
    // Acesso para membros não abre o caminho do atleta nem o guia.
    await page.getByRole('button', { name: 'Acesso para membros BirdieAtlas' }).click()
    await expect(page.getByRole('heading', { name: GUIDE })).toHaveCount(0)
  })
})

// Escolha lembrada sem flash (docs/PLANO_LANDING.md, 5.4): um script inline marca o <html> antes da pintura e o CSS esconde o start até o React restaurar.
test.describe('escolha lembrada antes da hidratação', () => {
  test.use({ reducedMotion: 'reduce' })

  const OPENER = 'Sou atleta · quero ver resultados'
  const delayScripts = (page: Page) =>
    page.route('**/_next/static/**/*.js', async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 1500))
      await route.continue()
    })
  const store = async (page: Page, choice: string | null) => {
    await page.goto('/')
    await page.evaluate((c) => (c ? localStorage.setItem('birdie_landing_choice', c) : localStorage.removeItem('birdie_landing_choice')), choice)
  }

  for (const choice of ['athlete', 'member'] as const) {
    test(`com "${choice}" guardado, o start não aparece nem antes da hidratação e "voltar" o traz de volta`, async ({ page }) => {
      await store(page, choice)
      await delayScripts(page)
      await page.reload({ waitUntil: 'domcontentloaded' })
      // O HTML do servidor ainda tem o start (o JS atrasado não rodou), mas ele está invisível e o <html> traz a escolha.
      await expect(page.locator('[data-landing-start] button')).toHaveCount(2)
      await expect(page.locator('html')).toHaveAttribute('data-landing-choice', choice)
      await expect(page.getByRole('button', { name: OPENER })).toBeHidden()
      // Depois da hidratação o React restaura o caminho.
      const back = page.getByRole('button', { name: /voltar/ })
      await expect(back).toBeVisible()
      await expect(page.locator('[data-landing-start]')).toHaveCount(0)
      await back.click()
      await expect(page.getByRole('button', { name: OPENER })).toBeVisible()
      await expect(page.locator('html')).not.toHaveAttribute('data-landing-choice')
      expect(await page.evaluate(() => localStorage.getItem('birdie_landing_choice'))).toBeNull()
    })
  }

  test('sem escolha guardada, o start aparece normalmente', async ({ page }) => {
    await store(page, null)
    await delayScripts(page)
    await page.reload({ waitUntil: 'domcontentloaded' })
    await expect(page.locator('html')).not.toHaveAttribute('data-landing-choice')
    await expect(page.getByRole('button', { name: OPENER })).toBeVisible()
  })

  test('valor inválido guardado é ignorado', async ({ page }) => {
    await store(page, 'qualquer')
    await page.reload()
    await expect(page.locator('html')).not.toHaveAttribute('data-landing-choice')
    await expect(page.getByRole('button', { name: OPENER })).toBeVisible()
  })

  test('atributo sobrando no <html> sem escolha guardada não esconde o start após navegar pelo app', async ({ page }) => {
    await page.goto(PROFILE_PATH)
    await page.evaluate(() => {
      localStorage.removeItem('birdie_landing_choice')
      document.documentElement.setAttribute('data-landing-choice', 'athlete')
    })
    await page.getByRole('link', { name: 'Voltar à página inicial do BirdieAtlas' }).click()
    await expect(page).toHaveURL(/\/$/)
    const opener = page.getByRole('button', { name: OPENER })
    await expect(opener).toBeVisible()
    await expect(page.locator('html')).not.toHaveAttribute('data-landing-choice')
    await opener.click()
    await expect(page.getByRole('button', { name: /voltar/ })).toBeVisible()
  })
})
