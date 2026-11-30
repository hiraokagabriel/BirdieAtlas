export const DEFAULT_PROFILE_SLUG = process.env.NEXT_PUBLIC_DEFAULT_PROFILE ?? 'fpb-sp'

const PROFILE_PATH_RE = /^\/p\/([^/]+)/

/** Caminho dentro de um perfil: `profilePath('fpb-sp', '/ranking')` → `/p/fpb-sp/ranking`. */
export function profilePath(perfil: string, path = ''): string {
  return `/p/${perfil}${path}`
}

/** Slug lido de `/p/<slug>` na URL atual; `null` no servidor ou fora de um perfil. */
export function slugFromPathname(pathname: string): string | null {
  const match = PROFILE_PATH_RE.exec(pathname)
  return match ? decodeURIComponent(match[1]) : null
}

export function currentProfileSlug(): string | null {
  if (typeof window === 'undefined') return null
  return slugFromPathname(window.location.pathname)
}
