import { expect, type Page } from '@playwright/test'
import type { WcagData } from './wcag-data.js'
import { PROFILE_PATH } from './env.js'

// Rotas auditadas (públicas e do admin) com o que garante que a página terminou de carregar dados reais.
// Usado pelos specs `wcag.spec.ts` (axe) e `wcag-targeted.spec.ts` (verificações que o axe não faz).

export interface PageCase {
  name: string
  path: () => string
  /** Garante que a página terminou de carregar os dados (e leva à aba/estado auditado). */
  ready: (page: Page) => Promise<void>
  /** A página força um tema, seja qual for a preferência (o telão é sempre escuro, docs/DESIGN.md, Layout > Telão). */
  forcedTheme?: 'dark'
}

const heading = (page: Page, name: string | RegExp, level?: number) =>
  expect(page.getByRole('heading', { name, ...(level ? { level } : {}) }).first()).toBeVisible()

const openTab = (page: Page, name: string) => page.getByRole('tab', { name, exact: true }).click()

/** A escolha anterior fica em localStorage e o cartão a restaura após a hidratação: se abriu num caminho, volta ao início antes de seguir. */
async function backToStart(p: Page) {
  const opener = p.getByRole('button', { name: 'Sou atleta · quero ver resultados' })
  const back = p.getByRole('button', { name: /voltar/i })
  await opener.or(back).first().waitFor()
  if (await back.isVisible()) await back.click({ force: true })
  await opener.waitFor()
}

/** Caminho "Sou atleta" da landing page (docs/PLANO_LANDING.md, 5.2), um caso por estado do cartão. */
function landingAthleteCases(): PageCase[] {
  const open = async (p: Page) => {
    await backToStart(p)
    await p.getByRole('button', { name: 'Sou atleta · quero ver resultados' }).click({ force: true })
  }
  const searchField = (p: Page) => expect(p.getByLabel('Buscar atleta ou código')).toBeVisible()
  const submit = async (p: Page, text: string, done: () => Promise<void>) => {
    await p.getByLabel('Buscar atleta ou código').fill(text)
    // Enter em vez de clique: a flutuação do cartão (A2) deixa o botão "instável" para o Playwright.
    await p.getByLabel('Buscar atleta ou código').press('Enter')
    await done()
  }
  const state = (name: string, setup: (p: Page) => Promise<unknown>, ready: (p: Page) => Promise<void>): PageCase => ({
    name: `landing page (atleta: ${name})`,
    path: () => '/',
    ready: async (p) => {
      await setup(p)
      await open(p)
      await searchField(p)
      await ready(p)
    },
  })
  return [
    state('carregado', async () => undefined, (p) => expect(p.locator('#cartao ul a').first()).toBeVisible()),
    // Guia "Como usar o modo público" (5.2.1): abas e demonstrações animadas (sem os vídeos).
    state('com o guia', (p) => p.route('**/landing/publico-*.webp', (route) => route.abort()), (p) => expect(p.getByRole('heading', { name: 'Como usar o modo público' })).toBeVisible()),
    // Os perfis vêm do servidor; os estados abaixo são os da busca, que roda no navegador.
    state('busca carregando', (p) => p.route(/\/athletes\/search/, () => new Promise(() => undefined)), (p) => submit(p, 'Zzqxwv', () => expect(p.getByRole('button', { name: 'Buscar', exact: true })).toBeDisabled())),
    state('busca com erro', (p) => p.route(/\/athletes\/search/, (route) => route.fulfill({ status: 422, json: { error: 'Termo inválido.' } })), (p) => submit(p, 'Zzqxwv', () => expect(p.locator('#cartao').getByRole('alert')).toHaveText('Termo inválido.'))),
    state('busca sem resultado', (p) => p.route(/\/athletes\/search/, (route) => route.fulfill({ json: { data: [], pagination: { page: 1, pageSize: 6, total: 0, totalPages: 0 } } })), (p) => submit(p, 'Zzqxwv', () => expect(p.getByText('Nenhum atleta encontrado. Confira a grafia')).toBeVisible())),
  ]
}

export function publicPages(data: () => WcagData): PageCase[] {
  return [
  {
    name: 'landing page (estado inicial)',
    path: () => '/',
    ready: async (p) => {
      await heading(p, 'Badminton do sorteio ao pódio', 1)
      await expect(p.getByRole('button', { name: 'Sou atleta · quero ver resultados' })).toBeVisible()
      await expect(p.getByRole('button', { name: 'Acesso para membros BirdieAtlas' })).toBeVisible()
    },
  },
  {
    name: 'início',
    path: () => PROFILE_PATH,
    ready: async (p) => {
      await expect(p.getByRole('region', { name: 'Ranking', exact: true }).getByRole('tablist')).toBeVisible()
    },
  },
  {
    name: 'início com busca',
    path: () => `${PROFILE_PATH}?q=${encodeURIComponent('Acesso')}`,
    ready: async (p) => {
      await heading(p, /Resultados para/)
      await expect(p.getByRole('link', { name: /Acesso 01/ }).first()).toBeVisible()
    },
  },
  {
    name: 'ranking',
    path: () => `${PROFILE_PATH}/ranking`,
    ready: async (p) => {
      await heading(p, 'Ranking', 1)
      // Carregou: ou há entradas (links para atletas) ou o aviso de vazio.
      await expect(p.locator(`a[href^="${PROFILE_PATH}/a/"]`).or(p.getByText('Nenhuma entrada encontrada')).first()).toBeVisible()
    },
  },
  {
    name: 'torneio encerrado (chave, pódio)',
    path: () => `${PROFILE_PATH}/t/${data().completed.tournament.slug}?aba=chaves`,
    ready: async (p) => {
      await expect(p.getByRole('region', { name: /^Chave de/ })).toBeVisible()
    },
  },
  {
    name: 'torneio com partida ao vivo',
    path: () => `${PROFILE_PATH}/t/${data().running.tournament.slug}`,
    ready: async (p) => {
      const live = p.getByRole('region', { name: 'Ao vivo agora' })
      await expect(live.getByText('Ao vivo', { exact: true })).toBeVisible()
      await expect(live.getByRole('article')).toBeVisible()
    },
  },
  {
    // "Encontre sua próxima partida": partidas de um jogador do torneio em andamento.
    name: 'partidas do jogador no torneio',
    path: () => `${PROFILE_PATH}/t/${data().running.tournament.slug}/jogador/${data().running.athletes[0]!.id}`,
    ready: async (p) => {
      await expect(p.getByRole('heading', { level: 1, name: data().running.athletes[0]!.name })).toBeVisible()
    },
  },
  {
    name: 'súmulas do torneio em andamento',
    path: () => `${PROFILE_PATH}/t/${data().running.tournament.slug}/sumulas`,
    ready: async (p) => {
      await expect(p.getByRole('article', { name: /^Súmula:/ }).first()).toBeVisible()
    },
  },
  {
    name: 'todas as chaves do torneio em andamento',
    path: () => `${PROFILE_PATH}/t/${data().running.tournament.slug}/chaves`,
    ready: async (p) => {
      await expect(p.getByRole('region', { name: /^Chave de/ }).first()).toBeVisible()
    },
  },
  {
    name: 'telão do torneio em andamento',
    path: () => `${PROFILE_PATH}/telao/${data().running.tournament.slug}`,
    forcedTheme: 'dark',
    ready: async (p) => {
      await expect(p.getByRole('article', { name: /^Quadra 1:/ })).toBeVisible()
      await expect(p.getByRole('heading', { name: 'Próximas partidas' })).toBeVisible()
    },
  },
  {
    name: 'torneio inexistente',
    path: () => `${PROFILE_PATH}/t/torneio-que-nao-existe`,
    ready: (p) => heading(p, 'Torneio não encontrado'),
  },
  {
    name: 'atleta (pódios, ranking, clube)',
    path: () => `${PROFILE_PATH}/a/${data().champion.id}`,
    ready: (p) => heading(p, data().champion.name, 1),
  },
  {
    name: 'atleta inexistente',
    path: () => `${PROFILE_PATH}/a/00000000-0000-0000-0000-000000000000`,
    ready: (p) => heading(p, /não encontrado/i),
  },
  {
    name: 'clube',
    path: () => `${PROFILE_PATH}/c/${data().club.slug}`,
    ready: (p) => heading(p, data().club.name, 1),
  },
  {
    name: 'rota inexistente (404)',
    path: () => '/pagina-que-nao-existe',
    ready: async (p) => {
      await expect(p.getByRole('heading', { level: 1 })).toBeVisible()
    },
  },
  ...landingAthleteCases(),
  {
    name: 'landing page (membros)',
    path: () => '/',
    ready: async (p) => {
      await backToStart(p)
      await p.getByRole('button', { name: 'Acesso para membros BirdieAtlas' }).click({ force: true })
      await expect(p.getByText('Escolha o seu perfil para entrar no painel.')).toBeVisible()
      await expect(p.locator('#cartao ul a').first()).toBeVisible()
      await expect(p.locator('#cartao').getByRole('button', { name: 'Criar perfil' })).toBeVisible()
    },
  },
  ]
}

export function adminPages(data: () => WcagData): PageCase[] {
  return [
  { name: 'dashboard', path: () => `${PROFILE_PATH}/admin`, ready: (p) => heading(p, 'Dashboard', 1) },
  {
    name: 'atletas',
    path: () => `${PROFILE_PATH}/admin/athletes`,
    ready: async (p) => {
      await expect(p.getByRole('table')).toBeVisible()
      await expect(p.getByRole('row').nth(1)).toBeVisible()
    },
  },
  {
    name: 'duplas',
    path: () => `${PROFILE_PATH}/admin/pairs`,
    ready: async (p) => {
      await heading(p, 'Duplas', 2)
      await expect(p.getByText(/Parceiro Acessível/).first()).toBeVisible()
    },
  },
  {
    name: 'clubes',
    path: () => `${PROFILE_PATH}/admin/clubs`,
    ready: async (p) => {
      await heading(p, 'Clubes', 2)
      await expect(p.getByText(data().club.name).first()).toBeVisible()
    },
  },
  {
    name: 'clube (detalhe)',
    path: () => `${PROFILE_PATH}/admin/clubs/${data().club.id}`,
    ready: (p) => heading(p, data().club.name),
  },
  {
    name: 'torneios',
    path: () => `${PROFILE_PATH}/admin/tournaments`,
    ready: async (p) => {
      await heading(p, 'Torneios', 2)
      await expect(p.locator(`a[href^="${PROFILE_PATH}/admin/tournaments/"]`).first()).toBeVisible()
    },
  },
  {
    name: 'torneio: inscrições (pendentes)',
    path: () => `${PROFILE_PATH}/admin/tournaments/${data().open.tournament.id}`,
    ready: async (p) => {
      await heading(p, data().open.tournament.name, 2)
      await expect(p.getByText(/Inscrito 02/).first()).toBeVisible()
    },
  },
  {
    name: 'torneio: chaveamento (em andamento)',
    path: () => `${PROFILE_PATH}/admin/tournaments/${data().running.tournament.id}`,
    ready: async (p) => {
      await openTab(p, 'Chaveamento')
      await expect(p.getByRole('region', { name: /^Chave de/ })).toBeVisible()
    },
  },
  {
    name: 'torneio: chaveamento (encerrado)',
    path: () => `${PROFILE_PATH}/admin/tournaments/${data().completed.tournament.id}`,
    ready: async (p) => {
      await openTab(p, 'Chaveamento')
      await expect(p.getByRole('region', { name: /^Chave de/ })).toBeVisible()
    },
  },
  {
    name: 'torneio: agenda',
    path: () => `${PROFILE_PATH}/admin/tournaments/${data().running.tournament.id}`,
    ready: async (p) => {
      await openTab(p, 'Agenda')
      await expect(p.getByText('Quadra 1').first()).toBeVisible()
    },
  },
  {
    name: 'torneio: configurações',
    path: () => `${PROFILE_PATH}/admin/tournaments/${data().running.tournament.id}`,
    ready: async (p) => {
      await openTab(p, 'Configurações')
      await expect(p.getByRole('tabpanel').getByRole('heading').first()).toBeVisible()
    },
  },
  {
    name: 'ao vivo (operador, quadra com partida)',
    path: () => `${PROFILE_PATH}/admin/live`,
    ready: async (p) => {
      await p.getByLabel('Torneio').selectOption({ label: data().running.tournament.name })
      await p.getByRole('button', { name: /^Quadra 1/ }).click()
      await expect(p.getByRole('region', { name: /^Partida ao vivo:/ })).toBeVisible()
    },
  },
  { name: 'perfil (vínculos)', path: () => `${PROFILE_PATH}/admin/perfil`, ready: (p) => heading(p, 'Perfil', 2) },
  {
    name: 'rankings',
    path: () => `${PROFILE_PATH}/admin/rankings`,
    ready: async (p) => {
      await heading(p, 'Rankings', 2)
      await expect(p.getByText(data().ranking.name).first()).toBeVisible()
    },
  },
  {
    name: 'ranking (detalhe, regras de pontos)',
    path: () => `${PROFILE_PATH}/admin/rankings/${data().ranking.id}`,
    ready: (p) => heading(p, data().ranking.name),
  },
  ]
}
