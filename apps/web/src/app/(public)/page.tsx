import type { Metadata } from 'next'
import Link from 'next/link'
import { unstable_rethrow } from 'next/navigation'
import type { Paginated } from '@birdie-atlas/types'
import { CreateProfileDialog } from '@/components/public/create-profile-dialog'
import { EmptyNotice, ErrorNotice } from '@/components/public/notices'
import { ROWS, ROW_LINK } from '@/components/public/rows'
import { apiFetch } from '@/lib/api'
import { profilePath } from '@/lib/profile'
import type { Tenant } from '@/lib/public-data'
import { cn } from '@/lib/utils'

// Perfis mudam sem deploy; renderiza por requisição.
export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: 'Escolha um perfil · BirdieAtlas',
  description: 'Escolha a confederação, federação ou clube para acompanhar torneios, resultados e rankings.',
}

const TYPE_LABEL: Record<Tenant['type'], string> = {
  confederation: 'Confederação',
  federation: 'Federação',
  club: 'Clube',
  private: 'Privado',
}

async function loadTenants(): Promise<Tenant[] | null> {
  try {
    return (await apiFetch<Paginated<Tenant>>('/tenants?pageSize=100')).data
  } catch (err) {
    unstable_rethrow(err)
    return null
  }
}

export default async function ProfilesPage() {
  const tenants = await loadTenants()

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl">Escolha um perfil</h1>
        <CreateProfileDialog />
      </div>
      <p className="text-muted-foreground">Cada perfil é uma confederação, federação, clube ou organização com seus próprios torneios, atletas e rankings.</p>
      {tenants === null ? (
        <ErrorNotice>Não foi possível carregar os perfis agora. Tente novamente em instantes.</ErrorNotice>
      ) : tenants.length === 0 ? (
        <EmptyNotice>Nenhum perfil criado ainda.</EmptyNotice>
      ) : (
        <ul className={ROWS}>
          {tenants.map((t) => (
            <li key={t.id} className="min-w-0">
              <Link href={profilePath(t.slug)} className={cn('flex min-h-14 items-center gap-3 px-4 py-2 font-medium', ROW_LINK)}>
                <span className="min-w-0 flex-1 break-words">{t.name}</span>
                <span className="shrink-0 text-xs font-normal text-muted-foreground">{TYPE_LABEL[t.type]}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
