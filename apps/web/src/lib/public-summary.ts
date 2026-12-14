import type { TournamentBranding } from '@birdie-atlas/validators'

// Resposta de `GET /tournaments/:id/public-summary`: o servidor (page.tsx) a busca e entrega pronta à tela, que antes
// precisava de duas chamadas em fila no navegador (torneio por slug, depois o resumo) antes de mostrar qualquer coisa.

export type PublicTournament = {
  id: string; name: string; slug: string; status: string; level: string
  startDate: string; endDate: string
  city: string | null; state: string | null; location: string | null
  branding?: TournamentBranding | null
}

export type CategorySummary = {
  id: string; name: string; discipline: string; drawType: string
  registrationCount: number; athleteCount: number
  matchCount: number; completedMatchCount: number
  hasPublishedDraw: boolean
}

export type PublicSummary = {
  tournament: PublicTournament
  categories: CategorySummary[]
  stats: { totalCategories: number; totalAthletes: number; totalMatches: number; completedMatches: number }
}
