import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { loadTenant } from '@/lib/public-data'
import { ProfileQueryReset } from '@/components/shared/profile-query-reset'

// Dentro de um perfil, o app instalado abre no portal dele (manifest.webmanifest/route.ts).
export async function generateMetadata({ params }: { params: Promise<{ perfil: string }> }): Promise<Metadata> {
  const { perfil } = await params
  return { manifest: `/p/${encodeURIComponent(perfil)}/manifest.webmanifest` }
}

// O perfil existe ou a rota inteira (site, telão e admin) responde 404. Falha da API cai em app/p/error.tsx.
export default async function ProfileLayout({ children, params }: { children: React.ReactNode; params: Promise<{ perfil: string }> }) {
  const { perfil } = await params
  if (!(await loadTenant(perfil))) notFound()
  return (
    <>
      <ProfileQueryReset perfil={perfil} />
      {children}
    </>
  )
}
