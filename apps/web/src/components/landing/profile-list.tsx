import Link from 'next/link'
import { CreateProfileDialog } from '@/components/public/create-profile-dialog'
import { EmptyNotice, ErrorNotice } from '@/components/public/notices'
import { ROWS, ROW_LINK } from '@/components/public/rows'
import { LANDING_PROFILES_ID } from '@/components/landing/ids'
import { profilePath } from '@/lib/profile'
import { TYPE_LABEL, loadTenantList } from '@/lib/public-data'
import { cn } from '@/lib/utils'

/** Lista de perfis abaixo do cartão. L2 e L3 a movem para dentro do cartão (docs/PLANO_LANDING.md). */
export async function ProfileList() {
  const loaded = await loadTenantList()
  const tenants = loaded.ok ? loaded.data : null
  return (
    <section aria-labelledby={`${LANDING_PROFILES_ID}-titulo`} className="mx-auto max-w-2xl scroll-mt-4 space-y-6 py-12">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id={`${LANDING_PROFILES_ID}-titulo`} tabIndex={-1} className="text-3xl focus:outline-none">
          Escolha um perfil
        </h2>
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
    </section>
  )
}
