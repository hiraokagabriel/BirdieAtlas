'use client'

import Link from 'next/link'
import { BackLink } from '@/components/public/back-link'
import { profilePath } from '@/lib/profile'
import { useProfileSlug } from '@/lib/use-profile-slug'

/** Corpo do 404 do atleta; `not-found.tsx` não recebe params, então o perfil vem da URL (cliente). */
export function AthleteNotFound() {
  const perfil = useProfileSlug()
  return (
    <div className="space-y-3">
      <BackLink perfil={perfil} />
      <h1 className="font-heading text-3xl font-bold leading-tight">Atleta não encontrado</h1>
      <p className="max-w-prose text-muted-foreground">
        O link que você acessou não corresponde a nenhum atleta. Confira o endereço ou busque o atleta pelo nome na página inicial.
      </p>
      <Link
        href={profilePath(perfil)}
        className="inline-flex h-11 items-center rounded-md bg-primary px-4 font-semibold text-primary-foreground transition-colors hover:bg-primary-strong"
      >
        Voltar para o início
      </Link>
    </div>
  )
}
