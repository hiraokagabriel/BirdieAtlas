/**
 * Grava os vídeos curtos da landing page (docs/PLANO_LANDING.md, seção 8).
 *
 * Roda no ambiente do E2E: banco `birdieatlas_e2e` (recriado a cada execução), API na 3201 e web na 3200.
 * Nunca toca o banco `birdie_atlas` nem as portas 3000/3001. Os dados são fictícios: um perfil
 * inventado ("Liga Aurora de Badminton") com torneios e atletas de nomes inventados.
 *
 * Uso: `pnpm landing:videos` na raiz (precisa de `docker compose up -d` e de `ffmpeg` no PATH).
 * `E2E_SKIP_BUILD=1` reaproveita o build do web em `.next-e2e` (como no E2E).
 */
import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs'
import net from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { chromium, expect, type Locator, type Page } from '@playwright/test'
import { api } from '../support/api.js'
import { API_PORT, API_URL, DATABASE_URL, REPO_ROOT, TENANT_SLUG, WEB_DIST_DIR, WEB_PORT, WEB_URL, assertE2eDatabase, databaseName } from '../support/env.js'
import globalSetup from '../support/global-setup.js'
import {
  createAthlete,
  createCategory,
  createTenant,
  createTournament,
  finalizeTournament,
  generateDraw,
  playWholeDraw,
  publishDraw,
  registerApproved,
  type Athlete,
} from '../support/factories.js'

const OUT_DIR = path.join(REPO_ROOT, 'apps/web/public/landing')
// O vídeo é 1280x720 nativo (sem upscaling); `zoom` 1,28 na página deixa a UI ~28% maior (equivale a um layout de 1000 px),
// e o texto fica legível quando o vídeo encolhe no celular. (O recordVideo do Playwright ignora deviceScaleFactor.)
const VIEWPORT = { width: 1280, height: 720 }
const ZOOM = 1.28
const VIDEO_SIZE = VIEWPORT
// Domínio fictício: o rodapé da imagem de pódios mostra NEXT_PUBLIC_SITE_URL e não pode mostrar localhost.
const FAKE_SITE_URL = 'https://liga-aurora.exemplo'
const MIN_SECONDS = 5
const MAX_SECONDS = 10
const FPS = 30
const HOLD_SECONDS = 1 // o último quadro (o resultado) fica parado por pelo menos 1 s
const FILE_TARGET_BYTES = 600_000 // meta por arquivo (o limite do plano é 1 MB)
const FILE_LIMIT_BYTES = 1_000_000
const TOTAL_LIMIT_BYTES = 4_000_000

const MEN = ['Rafael Moreira', 'Lucas Andrade', 'Bruno Tavares', 'Diego Ferraz']
const WOMEN = ['Camila Duarte', 'Helena Prado', 'Marina Lopes', 'Júlia Siqueira']

interface Clip {
  name: string
  /** Segundos do vídeo bruto até o primeiro quadro útil (a página já carregada). */
  usefulAtMs: number
  rawPath: string
}

function fail(message: string): never {
  console.error(`\n[landing:videos] ${message}`)
  process.exit(1)
}

function run(command: string, args: string[]): { ok: boolean; stderr: string } {
  const res = spawnSync(command, args, { encoding: 'utf8' })
  return { ok: res.status === 0, stderr: res.stderr ?? '' }
}

// ---------- servidores (mesmos comandos e variáveis do playwright.config.ts do E2E) ----------

const children: ChildProcess[] = []

function start(command: string, env: Record<string, string>): ChildProcess {
  // Em POSIX, grupo próprio de processos: permite matar a árvore inteira (pnpm -> node) pelo pid.
  const child = spawn(command, {
    cwd: REPO_ROOT,
    shell: true,
    detached: process.platform !== 'win32',
    stdio: ['ignore', 'ignore', 'inherit'],
    env: { ...process.env, ...env },
  })
  children.push(child)
  return child
}

/** Idempotente: esvazia a lista, então uma segunda chamada não repete nada. Só mata a árvore dos pids que este script subiu. */
function stopAll(): void {
  for (const child of children.splice(0)) {
    if (child.pid === undefined || child.exitCode !== null) continue
    if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'])
    else {
      try {
        process.kill(-child.pid, 'SIGTERM')
      } catch {
        // já terminou
      }
    }
  }
}

async function waitForUrl(url: string, timeoutMs: number): Promise<void> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    try {
      if ((await fetch(url)).ok) return
    } catch {
      // ainda subindo
    }
    await new Promise((resolve) => setTimeout(resolve, 500))
  }
  throw new Error(`Servidor não respondeu em ${url}.`)
}

function accepts(host: string, port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = net.connect({ host, port })
    socket.setTimeout(2000, () => socket.destroy())
    socket.once('connect', () => {
      socket.destroy()
      resolve(true)
    })
    socket.once('error', () => resolve(false))
  })
}

/** O web escuta em localhost (pode ser IPv6) e a API em 0.0.0.0: confere os três endereços. */
async function assertPortFree(port: number): Promise<void> {
  for (const host of ['127.0.0.1', 'localhost', '::1']) {
    if (await accepts(host, port)) fail(`A porta ${port} já está em uso (${host}). Pare o E2E ou outro processo nela e rode de novo.`)
  }
}

async function startServers(): Promise<void> {
  const webEnv = {
    PORT: String(WEB_PORT),
    NEXT_DIST_DIR: WEB_DIST_DIR,
    NEXT_PUBLIC_API_URL: API_URL,
    NEXT_PUBLIC_SITE_URL: FAKE_SITE_URL,
    PUBLIC_REVALIDATE_S: '0',
  }
  start('pnpm --filter @birdie-atlas/api exec tsx src/index.ts', {
    PORT: String(API_PORT),
    DATABASE_URL,
    DEFAULT_TENANT_SLUG: TENANT_SLUG,
    DEV_ADMIN_MODE: 'true',
    ADMIN_PIN: '',
  })
  await waitForUrl(`${API_URL}/dev/admin-mode`, 60_000)

  if (!process.env['E2E_SKIP_BUILD']) {
    console.log('[landing:videos] next build (use E2E_SKIP_BUILD=1 para reaproveitar o build)')
    const build = spawnSync('pnpm --filter web exec next build', { cwd: REPO_ROOT, shell: true, stdio: 'inherit', env: { ...process.env, ...webEnv } })
    if (build.status !== 0) throw new Error('next build falhou.')
  }
  start(`pnpm --filter web exec next start -p ${WEB_PORT}`, webEnv)
  await waitForUrl(`${WEB_URL}/offline`, 120_000)
}

// ---------- gravação ----------

/** Cursor desenhado na página: o vídeo do Playwright não mostra o ponteiro. */
const CURSOR_SCRIPT = `
(() => {
  const ZOOM = ${ZOOM}
  document.documentElement.style.zoom = String(ZOOM)
  const KEY = '__landing_cursor'
  const draw = (x, y) => {
    let el = document.getElementById('__cursor')
    if (!el) {
      el = document.createElement('div')
      el.id = '__cursor'
      el.setAttribute('aria-hidden', 'true')
      el.style.cssText = 'zoom:' + (1 / ZOOM) + ';position:fixed;left:0;top:0;width:22px;height:22px;z-index:2147483647;pointer-events:none;'
      el.innerHTML = '<svg width="22" height="22" viewBox="0 0 22 22"><path d="M3 2l15 8-6.5 1.8L8.8 18z" fill="#111" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>'
      document.documentElement.appendChild(el)
    }
    el.style.transform = 'translate(' + x + 'px,' + y + 'px)'
  }
  const saved = sessionStorage.getItem(KEY)
  window.addEventListener('DOMContentLoaded', () => { if (saved) { const p = JSON.parse(saved); draw(p.x, p.y) } })
  window.addEventListener('mousemove', (e) => { sessionStorage.setItem(KEY, JSON.stringify({ x: e.clientX, y: e.clientY })); draw(e.clientX, e.clientY) }, true)
})()
`

async function record(name: string, rawDir: string, scenario: (page: Page, markUseful: () => void) => Promise<void>): Promise<Clip> {
  const browser = await chromium.launch()
  const context = await browser.newContext({
    baseURL: WEB_URL,
    locale: 'pt-BR',
    timezoneId: 'America/Sao_Paulo',
    colorScheme: 'light',
    viewport: VIEWPORT,
    recordVideo: { dir: rawDir, size: VIDEO_SIZE },
  })
  await context.addInitScript(CURSOR_SCRIPT)
  const page = await context.newPage()
  const startedAt = Date.now()
  let usefulAtMs = 0
  try {
    await scenario(page, () => {
      usefulAtMs = Date.now() - startedAt
    })
  } finally {
    await context.close()
    await browser.close()
  }
  const rawPath = await page.video()?.path()
  if (!rawPath) throw new Error(`Sem vídeo bruto para ${name}.`)
  return { name, usefulAtMs, rawPath }
}

/** Move o cursor até o alvo (visível na gravação) e clica. */
async function clickWithCursor(page: Page, target: Locator): Promise<void> {
  await expect(target).toBeVisible()
  let box = await target.boundingBox()
  if (!box) throw new Error('Alvo sem caixa de layout.')
  if (box.y < 0 || box.y + box.height > VIEWPORT.height) {
    // Rolagem suave (e visível no vídeo) só quando o alvo está fora da tela; o salto seco confunde.
    await target.evaluate((el) => el.scrollIntoView({ block: 'nearest', behavior: 'smooth' }))
    await pause(page, 600)
    box = await target.boundingBox()
    if (!box) throw new Error('Alvo sem caixa de layout.')
  }
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 24 })
  await target.click()
}

/** Respiro para o espectador ler a tela (só existe na gravação; não é espera de teste). */
async function pause(page: Page, ms: number): Promise<void> {
  await page.waitForTimeout(ms)
}

/**
 * Desliza o cursor para um canto neutro depois do último estado: o vídeo do Playwright perde os quadros finais
 * se nada se mexe, e assim o estado final aparece na gravação (sem espera fixa).
 */
async function settle(page: Page): Promise<void> {
  await page.mouse.move(VIEWPORT.width - 40, VIEWPORT.height - 40, { steps: 40 })
}

// ---------- dados fictícios ----------

const TENANT = { name: 'Liga Aurora de Badminton', slug: 'liga-aurora' }
const PROFILE = `/p/${TENANT.slug}`
const VENUE = { city: 'Campinas', location: 'Ginásio Municipal Jardim das Flores' }

async function athletes(names: string[], gender: 'M' | 'F'): Promise<Athlete[]> {
  const created: Athlete[] = []
  for (const name of names) created.push(await createAthlete({ name, gender, tenant: TENANT.slug }))
  return created
}

async function prepareCategory(tournamentId: string, name: string, discipline: 'MS' | 'WS', people: Athlete[]) {
  const category = await createCategory(tournamentId, { name, discipline, tenant: TENANT.slug })
  await registerApproved(category.id, people, TENANT.slug)
  const draw = await generateDraw(category.id, 'random', TENANT.slug)
  await publishDraw(draw.id, TENANT.slug)
  return { category, draw }
}

// ---------- cenários ----------

async function fluxo(page: Page, markUseful: () => void): Promise<void> {
  const tournament = await createTournament({
    name: 'Aberto de Primavera',
    slug: 'aberto-primavera',
    status: 'in_progress',
    startDate: '2027-02-20',
    endDate: '2027-02-21',
    tenant: TENANT.slug,
    ...VENUE,
  })
  const people = await athletes(MEN, 'M')
  await page.goto(`${PROFILE}/admin/tournaments/${tournament.id}`)
  await page.getByRole('tab', { name: 'Configurações' }).waitFor()
  markUseful()
  await pause(page, 700)

  // 1. criar categoria
  await clickWithCursor(page, page.getByRole('tab', { name: 'Configurações' }))
  const form = page.getByRole('group', { name: 'Adicionar categoria' })
  await clickWithCursor(page, form.getByLabel('Nome da categoria'))
  await form.getByLabel('Nome da categoria').pressSequentially('Simples Masculino', { delay: 30 })
  await pause(page, 300)
  await clickWithCursor(page, page.getByRole('button', { name: 'Criar categoria' }))
  await expect(page.getByRole('listitem').filter({ hasText: 'Simples Masculino' })).toBeVisible()

  // Inscrições aprovadas entram pela API (a tela de inscrição não é o assunto do vídeo).
  const [category] = await api.get<{ id: string }[]>(`/tournaments/${tournament.id}/categories`, { tenant: TENANT.slug })
  if (!category) throw new Error('Categoria não criada.')
  await registerApproved(category.id, people, TENANT.slug)

  // 2. sortear
  await page.reload()
  await page.evaluate(() => window.scrollTo(0, 0)) // o reload restaura a rolagem; o vídeo começa pelo topo
  await clickWithCursor(page, page.getByRole('tab', { name: 'Chaveamento' }))
  await expect(page.getByText('Chave ainda não sorteada')).toBeVisible()
  await pause(page, 600)
  await clickWithCursor(page, page.getByText('Sorteio Aleatório', { exact: true }))
  await pause(page, 400)
  await clickWithCursor(page, page.getByRole('button', { name: 'Sortear chave' }))
  await expect(page.getByRole('region', { name: 'Chave de Simples Masculino' })).toBeVisible()
  await pause(page, 500)

  // 3. publicar
  await clickWithCursor(page, page.getByRole('button', { name: 'Publicar' }))
  await expect(page.getByText('Chaveamento publicado — visível na página pública')).toBeVisible()
  await settle(page)
}

async function podio(page: Page, markUseful: () => void): Promise<void> {
  const tournament = await createTournament({
    name: 'Copa Jacarandá',
    slug: 'copa-jacaranda',
    level: 'regional',
    status: 'in_progress',
    startDate: '2026-11-28',
    endDate: '2026-11-29',
    tenant: TENANT.slug,
    ...VENUE,
  })
  const men = await prepareCategory(tournament.id, 'Simples Masculino', 'MS', await athletes(MEN, 'M'))
  const women = await prepareCategory(tournament.id, 'Simples Feminino', 'WS', await athletes(WOMEN, 'F'))
  await playWholeDraw(men.draw.id, 1, TENANT.slug)
  await playWholeDraw(women.draw.id, 1, TENANT.slug)
  await finalizeTournament(tournament.id, TENANT.slug)

  await page.goto(`${PROFILE}/t/${tournament.slug}`)
  const download = page.getByRole('link', { name: 'Baixar imagem com todos os pódios' })
  await expect(download).toBeVisible()
  markUseful()

  const [file] = await Promise.all([page.waitForEvent('download'), clickWithCursor(page, download)])
  await file.path() // espera o download terminar
  // Mostra a imagem que foi baixada.
  await page.goto(`${PROFILE}/t/${tournament.slug}/share-image?format=podiums`)
  await expect(page.locator('img')).toBeVisible()
  // A imagem é retrato dentro de 16:9: preenche as faixas laterais com o --card do tema claro (branco) em vez do preto do visualizador.
  await page.evaluate(() => {
    document.documentElement.style.background = '#fff'
    document.body.style.background = '#fff'
  })
  await settle(page)
}

// ---------- conversão ----------

const probeSeconds = (file: string): number => {
  const res = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', file], { encoding: 'utf8' })
  const seconds = Number(res.stdout.trim())
  if (!Number.isFinite(seconds)) throw new Error(`ffprobe não leu a duração de ${file}: ${res.stderr}`)
  return seconds
}

function encode(clip: Clip, outDir: string): string[] {
  const trim = Math.max(0, clip.usefulAtMs / 1000 + 0.2) // o vídeo atrasa um pouco em relação ao relógio
  const raw = probeSeconds(clip.rawPath)
  const available = raw - trim
  console.log(`[landing:videos] ${clip.name}: bruto ${raw.toFixed(1)} s, útil a partir de ${trim.toFixed(1)} s`)
  if (available <= 0) throw new Error(`${clip.name}: gravação bruta curta demais (${raw.toFixed(1)} s).`)
  // Acelera só se preciso, deixando ao menos HOLD_SECONDS de folga para o quadro final parado.
  const room = MAX_SECONDS - HOLD_SECONDS
  const speed = available > room ? available / room : 1
  if (speed > 2) throw new Error(`${clip.name}: gravação de ${available.toFixed(1)} s longa demais (máximo útil ${room * 2} s).`)
  const shown = available / speed
  const pad = Math.max(HOLD_SECONDS, MIN_SECONDS + 0.1 - shown) // quadro final parado: >= 1 s e completa o mínimo de 5 s
  const filter = [`setpts=PTS/${speed.toFixed(4)}`, `fps=${FPS}`, 'scale=1280:720', ...(pad > 0 ? [`tpad=stop_mode=clone:stop_duration=${pad.toFixed(2)}`] : [])].join(',')
  const base = ['-y', '-v', 'error', '-ss', trim.toFixed(2), '-i', clip.rawPath, '-an', '-vf', filter, '-t', String(MAX_SECONDS)]

  const outputs: string[] = []
  const attempt = (ext: 'webm' | 'mp4', crfs: number[], codec: string[]): void => {
    const out = path.join(outDir, `${clip.name}.${ext}`)
    for (const crf of crfs) {
      const res = run('ffmpeg', [...base, ...codec, '-crf', String(crf), out])
      if (!res.ok) throw new Error(`ffmpeg falhou em ${out}: ${res.stderr}`)
      if (statSync(out).size <= FILE_TARGET_BYTES) break
    }
    if (statSync(out).size > FILE_LIMIT_BYTES) throw new Error(`${out} passou de 1 MB.`)
    outputs.push(out)
  }
  attempt('webm', [34, 38, 42, 46, 50, 54, 58, 62], ['-c:v', 'libvpx-vp9', '-b:v', '0', '-row-mt', '1', '-pix_fmt', 'yuv420p'])
  attempt('mp4', [26, 30, 34, 38, 42, 46, 50], ['-c:v', 'libx264', '-preset', 'slow', '-pix_fmt', 'yuv420p', '-movflags', '+faststart'])

  // Capa = último quadro útil (o resultado), não o primeiro (no fluxo seria o estado vazio).
  const poster = path.join(outDir, `${clip.name}.webp`)
  const posterAt = Math.max(trim, raw - 1).toFixed(2)
  const res = run('ffmpeg', ['-y', '-v', 'error', '-ss', posterAt, '-i', clip.rawPath, '-frames:v', '1', '-vf', 'scale=1280:720', '-quality', '70', poster])
  if (!res.ok) throw new Error(`ffmpeg falhou na capa de ${clip.name}: ${res.stderr}`)
  outputs.push(poster)
  return outputs
}

// ---------- principal ----------

async function main(): Promise<void> {
  if (!run('ffmpeg', ['-version']).ok || !run('ffprobe', ['-version']).ok) {
    fail('ffmpeg (e ffprobe) não encontrado no PATH. Instale o ffmpeg e rode de novo; nenhum arquivo foi gerado.')
  }
  assertE2eDatabase()
  console.log(`[landing:videos] banco: ${databaseName()} | API ${API_URL} | web ${WEB_URL}`)
  await assertPortFree(API_PORT)
  await assertPortFree(WEB_PORT)

  const work = mkdtempSync(path.join(tmpdir(), 'landing-videos-'))
  workDir = work
  const rawDir = path.join(work, 'raw')
  const outDir = path.join(work, 'out')
  mkdirSync(outDir, { recursive: true })
  try {
    await startServers()
    await globalSetup() // recria o banco do E2E (db:reset + seed) e liga o modo admin
    await createTenant({ name: TENANT.name, slug: TENANT.slug })
    const clips: Clip[] = []
    for (const [name, scenario] of [['landing-fluxo', fluxo], ['landing-podio', podio]] as const) {
      console.log(`[landing:videos] gravando ${name}`)
      clips.push(await record(name, rawDir, scenario))
    }
    stopAll()

    const files = clips.flatMap((clip) => encode(clip, outDir))
    const total = files.reduce((sum, file) => sum + statSync(file).size, 0)
    for (const file of files) console.log(`  ${path.basename(file)}: ${(statSync(file).size / 1024).toFixed(0)} KB`)
    console.log(`  total: ${(total / 1024).toFixed(0)} KB`)
    if (total > TOTAL_LIMIT_BYTES) throw new Error('A pasta passou de 4 MB; nada foi copiado. Ajuste os cenários.')

    // Só copia depois de tudo pronto: nunca fica arquivo pela metade.
    mkdirSync(OUT_DIR, { recursive: true })
    for (const file of readdirSync(outDir)) copyFileSync(path.join(outDir, file), path.join(OUT_DIR, file))
    console.log(`[landing:videos] pronto: ${OUT_DIR}`)
  } finally {
    cleanup()
  }
}

let workDir: string | undefined

function cleanup(): void {
  stopAll()
  if (workDir && existsSync(workDir)) rmSync(workDir, { recursive: true, force: true })
  workDir = undefined
}

process.on('SIGINT', () => {
  cleanup()
  process.exit(130)
})

main().catch((error: unknown) => {
  cleanup()
  fail(error instanceof Error ? error.message : String(error))
})
