'use client'

import { profilePath } from '@/lib/profile'
import { useProfileSlug } from '@/lib/use-profile-slug'
import Link from 'next/link'
import { Button } from '@/components/ui/button'

export default function NotFound() {
  const perfil = useProfileSlug()
  return (
    <div className="flex flex-col items-center justify-center h-96 gap-4">
      <h2 className="text-2xl font-bold">Torneio não encontrado</h2>
      <p className="text-muted-foreground">O torneio que você está procurando não existe.</p>
      <Button asChild><Link href={profilePath(perfil, '/admin/tournaments')}>Ver todos os torneios</Link></Button>
    </div>
  )
}
