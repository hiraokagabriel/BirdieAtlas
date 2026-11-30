'use client'

import { useParams } from 'next/navigation'
import { DEFAULT_PROFILE_SLUG } from './profile'

/** Slug do perfil da rota `/p/[perfil]` (cliente). Fica fora de `profile.ts` para este poder ser importado no servidor. */
export function useProfileSlug(): string {
  const params = useParams<{ perfil?: string }>()
  return params?.perfil ?? DEFAULT_PROFILE_SLUG
}
