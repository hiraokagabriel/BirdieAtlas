'use client'

import type { Ref } from 'react'
import { ProfilePicker, useLandingProfiles } from '@/components/landing/profile-picker'
import { CreateProfileDialog } from '@/components/public/create-profile-dialog'
import { Button } from '@/components/ui/button'
import { profilePath } from '@/lib/profile'
import type { Tenant } from '@/lib/public-data'

/** Caminho "Acesso para membros" do cartão (docs/PLANO_LANDING.md, 5.3): perfil, depois a tela de PIN do admin. */
export function MemberPath({ onBack, backRef, initialTenants }: { onBack: () => void; backRef: Ref<HTMLButtonElement>; initialTenants: Tenant[] | null }) {
  const profiles = useLandingProfiles(initialTenants)
  return (
    <div className="space-y-4">
      <h2 className="sr-only">Acesso para membros</h2>
      <Button ref={backRef} type="button" variant="ghost" className="-ml-2 h-11 px-2 text-muted-foreground" onClick={onBack}>
        <span aria-hidden="true">←</span> voltar
      </Button>
      <p>Escolha o seu perfil para entrar no painel.</p>
      <ProfilePicker profiles={profiles} href={(slug) => profilePath(slug, '/admin')} />
      <div className="border-t border-border pt-4">
        <CreateProfileDialog />
      </div>
    </div>
  )
}
