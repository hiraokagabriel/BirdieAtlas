// Regras puras da landing page (docs/PLANO_LANDING.md, 5.4). A regra de "partida parada" fica em @birdie-atlas/validators.

/** Chave da escolha guardada no navegador (5.4). Só 'athlete' está ativo na fatia L2; 'member' vem na L3. */
export const LANDING_CHOICE_KEY = 'birdie_landing_choice'

export type LandingChoice = 'athlete' | 'member'

export function parseLandingChoice(value: string | null): LandingChoice | null {
  return value === 'athlete' || value === 'member' ? value : null
}
