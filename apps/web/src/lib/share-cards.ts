import { TOURNAMENT_LEVEL_LABELS, TOURNAMENT_LEVELS, type TournamentBranding } from '@birdie-atlas/validators'
import { summarizeAthlete, type HistoryEntryLike, type RankingPositionLike } from './athlete-stats'
import { formatDateRange, initials } from './format'
import { disciplineLabel } from './labels'
import { cleanText, joinNames, truncateText } from './share'

// Modelos das imagens de compartilhamento. Todo texto já sai limpo e limitado em tamanho,
// para nenhum nome comprido quebrar o layout; quem desenha só precisa posicionar.

const NAME_MAX = 30
const TITLE_MAX = 64
const CATEGORY_MAX = 34

/** Quantas categorias cabem em cada formato antes do "+N categorias". */
export const PODIUM_CATEGORY_LIMIT = { landscape: 3, portrait: 3 } as const

// ---------------------------------------------------------------------------
// Torneio
// ---------------------------------------------------------------------------
export interface TournamentCardInput {
  tournament: {
    name: string
    status: string
    level: string
    startDate: string
    endDate: string
    city: string | null
    state: string | null
    branding?: TournamentBranding | null
  }
  categories: readonly { id: string; name: string }[]
  stats: { totalCategories: number; totalAthletes: number; totalMatches: number; completedMatches: number }
  /** Inscrições públicas por categoria, com a colocação final (só preenchida em torneio encerrado). */
  registrationsByCategory: ReadonlyMap<string, readonly PlacedRegistration[]>
}

export interface PlacedRegistration {
  athleteName: string | null
  athlete2Name: string | null
  finalPlacement: number | null
}

export interface PodiumCategory {
  name: string
  first: string[]
  second: string[]
  third: string[]
}

export interface TournamentCardModel {
  name: string
  levelLabel: string
  dateRange: string
  place: string
  completed: boolean
  statusLabel: string
  podium: PodiumCategory[]
  /** Identidade visual do torneio (cores e logo); `null` = visual padrão do BirdieAtlas. */
  branding: TournamentBranding | null
  stats: { categories: number; athletes: number; matches: number }
}

const STATUS_LABELS: Record<string, string> = {
  registration_open: 'Inscrições abertas',
  registration_closed: 'Inscrições encerradas',
  in_progress: 'Em andamento',
  completed: 'Encerrado',
  cancelled: 'Cancelado',
}

export function levelLabel(level: string): string {
  const known = TOURNAMENT_LEVELS.find((l) => l === level)
  return known ? TOURNAMENT_LEVEL_LABELS[known] : cleanText(level)
}

function namesWithPlacement(regs: readonly PlacedRegistration[], placement: number): string[] {
  return regs
    .filter((r) => r.finalPlacement === placement)
    // Limite por atleta, e não pela dupla inteira: a imagem de todos os pódios mostra um nome por linha.
    .map((r) => joinNames([truncateText(r.athleteName, NAME_MAX), truncateText(r.athlete2Name, NAME_MAX)]))
    .filter(Boolean)
}

export function buildTournamentCard(input: TournamentCardInput): TournamentCardModel {
  const { tournament, categories, stats, registrationsByCategory } = input
  const completed = tournament.status === 'completed'

  // Pódio só existe com o torneio encerrado; categoria sem campeão definido fica de fora.
  const podium: PodiumCategory[] = completed
    ? categories.flatMap((category) => {
        const regs = registrationsByCategory.get(category.id) ?? []
        const first = namesWithPlacement(regs, 1)
        if (first.length === 0) return []
        return [
          {
            name: truncateText(category.name, CATEGORY_MAX),
            first,
            second: namesWithPlacement(regs, 2),
            third: namesWithPlacement(regs, 3),
          },
        ]
      })
    : []

  return {
    name: truncateText(tournament.name, TITLE_MAX),
    levelLabel: levelLabel(tournament.level),
    dateRange: formatDateRange(tournament.startDate, tournament.endDate),
    place: truncateText([tournament.city, tournament.state].filter(Boolean).join(' / '), 40),
    completed,
    statusLabel: STATUS_LABELS[tournament.status] ?? '',
    podium,
    branding: tournament.branding ?? null,
    stats: { categories: stats.totalCategories, athletes: stats.totalAthletes, matches: stats.totalMatches },
  }
}

/**
 * Imagem com todos os pódios (`?format=podiums`): largura fixa e altura que cresce com as categorias.
 * As medidas ficam aqui porque o cálculo da altura e o desenho (`share-image/cards.tsx`) precisam bater:
 * o Satori corta o que passa do tamanho da imagem.
 */
export const PODIUMS_LAYOUT = {
  width: 1080,
  padding: 64,
  /** Marca, nível, título (até 2 linhas), datas e local. */
  header: 420,
  gap: 32,
  panelPadding: 44,
  /** Título "PÓDIOS" do painel e o espaço abaixo dele. */
  panelTitle: 72,
  columns: 2,
  columnGap: 36,
  rowGap: 32,
  /** Nome da categoria no topo de cada bloco. */
  blockName: 36,
  /** Uma colocação (atleta, ou o primeiro nome da dupla). */
  line: 50,
  /** O segundo nome da dupla, logo abaixo do primeiro. */
  extraLine: 32,
  footer: 40,
  /** Acima disso a imagem passa de ~6 mil px (pesada e ilegível no celular); o resto vira "+ N categorias". */
  maxCategories: 24,
} as const

/**
 * Uma linha por atleta: a dupla ("Ana / Bia") ocupa duas.
 * shortcut: atleta de simples com " / " no nome também quebra em duas linhas (a altura continua certa);
 * guardar a dupla como tupla em `PodiumCategory` se isso aparecer em dado real.
 */
export function podiumNameLines(name: string): string[] {
  return name.split(' / ')
}

export function podiumBlockHeight(category: PodiumCategory): number {
  const names = [...category.first, ...category.second, ...category.third]
  const lines = names.reduce((sum, name) => sum + podiumNameLines(name).length, 0)
  return PODIUMS_LAYOUT.blockName + names.length * PODIUMS_LAYOUT.line + (lines - names.length) * PODIUMS_LAYOUT.extraLine
}

/** Categorias em linhas de `columns`, cada linha com a altura do bloco mais alto. */
export function podiumRows(podium: readonly PodiumCategory[]): { categories: PodiumCategory[]; height: number }[] {
  const shown = podium.slice(0, PODIUMS_LAYOUT.maxCategories)
  const rows: { categories: PodiumCategory[]; height: number }[] = []
  for (let i = 0; i < shown.length; i += PODIUMS_LAYOUT.columns) {
    const categories = shown.slice(i, i + PODIUMS_LAYOUT.columns)
    rows.push({ categories, height: Math.max(...categories.map(podiumBlockHeight)) })
  }
  return rows
}

export function podiumsImageHeight(podium: readonly PodiumCategory[]): number {
  const L = PODIUMS_LAYOUT
  const rows = podiumRows(podium)
  const body = rows.reduce((sum, row) => sum + row.height, 0) + Math.max(rows.length - 1, 0) * L.rowGap
  const hiddenLine = podium.length > L.maxCategories ? L.rowGap + L.line : 0
  return L.padding * 2 + L.header + L.gap + L.panelPadding * 2 + L.panelTitle + body + hiddenLine + L.gap + L.footer
}

/** Página do PDF dos pódios: 1080 x 1920 (9:16), a proporção de uma tela de celular em pé. */
export const PODIUM_PAGE = {
  width: 1080,
  height: 1920,
  /** Cabeçalho reduzido das páginas seguintes (marca e nome do torneio). */
  continuationHeader: 130,
  /** Limite de categorias no PDF (o resto fica na página do torneio). */
  maxCategories: 60,
} as const

export interface PodiumPage {
  rows: { categories: PodiumCategory[]; height: number }[]
  /** Posição da página (0 = primeira, com o cabeçalho completo) e total de páginas. */
  index: number
  count: number
}

/** Reparte as categorias em páginas 9:16: cada linha de blocos inteira numa página, sem cortar nome de atleta. */
export function podiumPages(podium: readonly PodiumCategory[]): PodiumPage[] {
  const L = PODIUMS_LAYOUT
  const shown = podium.slice(0, PODIUM_PAGE.maxCategories)
  const rows: PodiumPage['rows'] = []
  for (let i = 0; i < shown.length; i += L.columns) {
    const categories = shown.slice(i, i + L.columns)
    rows.push({ categories, height: Math.max(...categories.map(podiumBlockHeight)) })
  }
  const fixed = L.padding * 2 + L.gap * 2 + L.panelPadding * 2 + L.panelTitle + L.footer
  const space = (first: boolean) => PODIUM_PAGE.height - fixed - (first ? L.header : PODIUM_PAGE.continuationHeader)
  const pages: PodiumPage['rows'][] = [[]]
  let used = 0
  for (const row of rows) {
    const current = pages[pages.length - 1]!
    const need = row.height + (current.length > 0 ? L.rowGap : 0)
    if (current.length > 0 && used + need > space(pages.length === 1)) {
      pages.push([row])
      used = row.height
    } else {
      current.push(row)
      used += need
    }
  }
  return pages.map((pageRows, index) => ({ rows: pageRows, index, count: pages.length }))
}

/** Campeão para o texto de compartilhamento: só quando há uma única categoria com pódio. */
export function singleChampion(podium: readonly PodiumCategory[]): string {
  return podium.length === 1 ? (podium[0]?.first.join(' / ') ?? '') : ''
}

// ---------------------------------------------------------------------------
// Atleta
// ---------------------------------------------------------------------------
export interface AthleteCardInput {
  athlete: { name: string }
  currentClub: { clubName: string | null; city: string | null; state: string | null } | null
  rankingPositions: readonly (RankingPositionLike & { rankingName: string; discipline: string })[]
  tournamentHistory: readonly HistoryEntryLike[]
}

export interface AthleteCardModel {
  name: string
  initials: string
  clubName: string
  place: string
  tournaments: number
  titles: number
  podiums: number
  bestPosition: number | null
  bestRankingName: string
}

export function buildAthleteCard(input: AthleteCardInput): AthleteCardModel {
  const summary = summarizeAthlete(input.tournamentHistory, input.rankingPositions)
  const best = input.rankingPositions
    .filter((r) => r.position !== null)
    .sort((a, b) => (a.position ?? Infinity) - (b.position ?? Infinity))[0]
  const name = truncateText(input.athlete.name, TITLE_MAX)
  const club = input.currentClub
  return {
    name,
    initials: initials(name),
    clubName: truncateText(club?.clubName, 44),
    place: truncateText([club?.city, club?.state].filter(Boolean).join(' / '), 30),
    tournaments: summary.tournaments,
    titles: summary.titles,
    podiums: summary.podiums,
    bestPosition: summary.bestRankingPosition,
    bestRankingName: best ? truncateText(`${best.rankingName} · ${disciplineLabel(best.discipline)}`, 52) : '',
  }
}

// ---------------------------------------------------------------------------
// Ranking
// ---------------------------------------------------------------------------
export interface RankingCardInput {
  name: string
  discipline: string
  year: number
  tenantName: string
  entries: readonly {
    position: number
    totalPoints: number
    athleteName: string
    athlete2Name: string | null
  }[]
}

export interface RankingCardRow {
  position: number
  name: string
  points: string
}

export interface RankingCardModel {
  title: string
  disciplineLabel: string
  year: number
  federation: string
  rows: RankingCardRow[]
}

export const RANKING_CARD_ROWS = 10

export function buildRankingCard(input: RankingCardInput): RankingCardModel {
  return {
    title: truncateText(input.name, TITLE_MAX),
    disciplineLabel: disciplineLabel(input.discipline),
    year: input.year,
    federation: truncateText(input.tenantName, 48),
    rows: input.entries.slice(0, RANKING_CARD_ROWS).map((e) => ({
      position: e.position,
      name: truncateText(joinNames([e.athleteName, e.athlete2Name]), 38),
      points: e.totalPoints.toLocaleString('pt-BR'),
    })),
  }
}
