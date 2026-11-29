import { notFound } from 'next/navigation'
import { loadTenant } from '@/lib/public-data'
import { ProfileQueryReset } from '@/components/shared/profile-query-reset'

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
