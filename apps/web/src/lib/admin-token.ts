// Token da sessão de admin por PIN (API com ADMIN_PIN), guardado neste navegador.
// Sem PIN na API, nunca há token e nada muda. localStorage pode faltar (aba privada, bloqueio): sem ele, só não há sessão.

import { currentProfileSlug } from '@/lib/profile'

// Um token por perfil: cada perfil tem o próprio PIN.
// Fora de um perfil (ex.: `/`), nenhum token: o de um perfil não vale em outro contexto.
function storageKey(): string | null {
  const slug = currentProfileSlug()
  return slug ? `birdie_admin_token:${slug}` : null
}

export function getAdminToken(): string | null {
  const key = storageKey()
  if (key === null) return null
  try {
    return window.localStorage.getItem(key)
  } catch {
    return null
  }
}

export function setAdminToken(token: string | null): void {
  const key = storageKey()
  if (key === null) return
  try {
    // Chave de antes dos perfis: sessão órfã.
    window.localStorage.removeItem('birdie_admin_token')
    if (token) window.localStorage.setItem(key, token)
    else window.localStorage.removeItem(key)
  } catch {
    // Sem armazenamento não dá para guardar a sessão: o admin continua sem token e vê o 403 normal.
  }
}

/** `Authorization` (quando há sessão de admin) e `X-Tenant` (quando a URL está num perfil), para fetch direto à API. */
export function adminAuthHeaders(): Record<string, string> {
  const token = getAdminToken()
  const slug = currentProfileSlug()
  return {
    ...(token && { Authorization: `Bearer ${token}` }),
    ...(slug && { 'X-Tenant': slug }),
  }
}
