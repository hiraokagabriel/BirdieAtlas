import Link from 'next/link'
import { ChevronLeft } from 'lucide-react'
import { BrandMark } from '@/components/shared/brand-mark'
import { PublicNavLinks, PublicTabBar } from '@/components/shared/public-nav'
import { ThemeToggle } from '@/components/shared/theme-toggle'
import { MAIN_CONTENT_ID, SkipLink } from '@/components/shared/skip-link'
import { profilePath } from '@/lib/profile'
import { loadTenant } from '@/lib/public-data'

export default async function ProfileSiteLayout({ children, params }: { children: React.ReactNode; params: Promise<{ perfil: string }> }) {
  const { perfil } = await params
  const tenant = await loadTenant(perfil)

  return (
    <div className="min-h-screen bg-background">
      <SkipLink />
      <header className="sticky top-0 z-30 border-b border-border bg-background print:hidden">
        <div className="mx-auto flex min-h-15 max-w-6xl flex-wrap items-center gap-x-2 px-4 py-1 md:flex-nowrap md:gap-6 md:py-0">
          <Link
            href="/"
            aria-label="Voltar à página inicial do BirdieAtlas"
            className="-mr-1 inline-flex size-11 md:-mr-5 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          >
            <ChevronLeft className="size-4" aria-hidden="true" />
          </Link>
          <Link href={profilePath(perfil)} className="inline-flex h-11 items-center gap-2 font-heading text-[1.375rem] font-bold leading-none">
            <BrandMark />
            <span>
              Birdie<span className="text-primary">Atlas</span>
            </span>
          </Link>
          <Link href={profilePath(perfil)} className="order-3 inline-flex h-9 min-w-0 basis-full items-center text-sm md:order-none md:h-11 md:basis-auto font-semibold text-muted-foreground hover:text-foreground">
            <span className="truncate">{tenant?.name ?? perfil}</span>
          </Link>
          <nav aria-label="Navegação principal" className="ml-auto flex items-center gap-1">
            <PublicNavLinks />
            <ThemeToggle />
          </nav>
        </div>
      </header>
      <main id={MAIN_CONTENT_ID} tabIndex={-1} className="mx-auto max-w-6xl px-4 pt-6 pb-[calc(6rem+env(safe-area-inset-bottom))] focus:outline-none md:pt-8 md:pb-12 print:max-w-none print:p-0">
        {children}
      </main>
      <PublicTabBar />
    </div>
  )
}
