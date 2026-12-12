// Regras puras da landing page (docs/PLANO_LANDING.md, 5.4). A regra de "partida parada" fica em @birdie-atlas/validators.

/** Chave da escolha guardada no navegador (5.4). */
export const LANDING_CHOICE_KEY = 'birdie_landing_choice'

/** Atributo do <html> posto pelo script inline antes da pintura, quando há escolha guardada (5.4). */
export const LANDING_CHOICE_ATTR = 'data-landing-choice'

/** Evento que o rodapé dispara para abrir o caminho de membros no cartão (5.3). */
export const LANDING_OPEN_MEMBER_EVENT = 'birdie:landing-open-member'

/** Por quanto tempo os perfis e o atalho "ao vivo" do cartão contam como frescos (5.2). */
export const STALE_MS = 60_000

export type LandingChoice = 'athlete' | 'member'

export function parseLandingChoice(value: string | null): LandingChoice | null {
  return value === 'athlete' || value === 'member' ? value : null
}

/** Script síncrono da landing: lê a escolha e marca o <html> antes da primeira pintura (sem flash do start). */
export const LANDING_CHOICE_SCRIPT = `try{var c=localStorage.getItem(${JSON.stringify(LANDING_CHOICE_KEY)});if(c==='athlete'||c==='member')document.documentElement.setAttribute(${JSON.stringify(LANDING_CHOICE_ATTR)},c)}catch(e){}`

/**
 * Altura estimada (px, do corpo do cartão) dos estados restaurados, para reservar espaço enquanto o start fica invisível (5.4).
 * Medida em 375 e 1440 px com a lista de perfis aberta: topo da lista + linhas de ~57 px + botão "ver todos" quando há mais de 6.
 * shortcut: constantes medidas no CSS atual; se a lista de perfis mudar de altura, remeça (o custo é só um salto pequeno).
 */
export const MIN_PROFILES_TO_RESERVE = 2

export function reservedCardHeights(tenantCount: number, visible = 6): { athlete: number; member: number } | null {
  // Com 0 ou 1 perfil a estimativa erra por dezenas de px (cartão encolhe ou cresce): sem reserva e sem script (5.4).
  if (tenantCount < MIN_PROFILES_TO_RESERVE) return null
  const rows = Math.min(tenantCount, visible) * 57 + (tenantCount > visible ? 56 : 0)
  return { athlete: 313 + rows, member: 218 + rows }
}
