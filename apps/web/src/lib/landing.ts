// Regras puras da landing page (docs/PLANO_LANDING.md, 5.4). A regra de "partida parada" fica em @birdie-atlas/validators.

/** Chave da escolha guardada no navegador (5.4). */
export const LANDING_CHOICE_KEY = 'birdie_landing_choice'

/** Evento que o rodapé dispara para abrir o caminho de membros no cartão (5.3). */
export const LANDING_OPEN_MEMBER_EVENT = 'birdie:landing-open-member'

/** Por quanto tempo os perfis e o atalho "ao vivo" do cartão contam como frescos (5.2). */
export const STALE_MS = 60_000

export type LandingChoice = 'athlete' | 'member'

export function parseLandingChoice(value: string | null): LandingChoice | null {
  return value === 'athlete' || value === 'member' ? value : null
}
