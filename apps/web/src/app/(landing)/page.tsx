import type { Metadata } from 'next'
import { BrandMark } from '@/components/shared/brand-mark'
import { MAIN_CONTENT_ID, SkipLink } from '@/components/shared/skip-link'
import { ThemeToggle } from '@/components/shared/theme-toggle'
import { AboutSections } from '@/components/landing/about-sections'
import { LandingCard } from '@/components/landing/landing-card'
import { LearnMoreLink } from '@/components/landing/learn-more-link'
import { OrganizerLink } from '@/components/landing/organizer-link'
import { LANDING_CHOICE_SCRIPT, reservedCardHeights } from '@/lib/landing'
import { loadTenantList } from '@/lib/public-data'

// Perfis mudam sem deploy; renderiza por requisição (também mantém o ano do rodapé atual).
export const dynamic = 'force-dynamic'

const TITLE = 'BirdieAtlas · Torneios de badminton do sorteio ao pódio'
const DESCRIPTION = 'Inscrições, chaves, agenda, placar ao vivo e ranking de torneios de badminton num lugar só, para federações, clubes e organizadores.'

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: '/' },
  openGraph: { type: 'website', locale: 'pt_BR', siteName: 'BirdieAtlas', title: TITLE, description: DESCRIPTION, url: '/' },
  twitter: { card: 'summary_large_image', title: TITLE, description: DESCRIPTION },
}

export default async function LandingPage() {
  const tenants = await loadTenantList()
  return (
      <div className="min-h-screen bg-background">
        {/* Só com perfis suficientes para estimar a altura do estado restaurado (5.4); senão nada é escondido. */}
        {tenants.ok && reservedCardHeights(tenants.data.length) && <script dangerouslySetInnerHTML={{ __html: LANDING_CHOICE_SCRIPT }} />}
        <SkipLink />
        <header className="border-b border-border bg-background">
          <div className="mx-auto flex h-15 max-w-6xl items-center gap-2 px-4 md:gap-6">
            <span className="inline-flex h-11 items-center gap-2 font-heading text-[1.375rem] font-bold leading-none">
              <BrandMark />
              <span>
                Birdie<span className="text-primary">Atlas</span>
              </span>
            </span>
            <div className="ml-auto flex items-center gap-1">
              <ThemeToggle />
            </div>
          </div>
        </header>
        <main id={MAIN_CONTENT_ID} tabIndex={-1} className="mx-auto max-w-6xl px-4 focus:outline-none">
          <section className="flex min-h-[calc(100svh-3.75rem)] flex-col items-center justify-start gap-4 pb-12 pt-12 md:pt-20">
            <LandingCard initialTenants={tenants.ok ? tenants.data : null} />
            <LearnMoreLink />
          </section>
          <AboutSections />
        </main>
        <footer className="border-t border-border">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-6 px-4 py-2 text-sm text-muted-foreground">
            <span>BirdieAtlas · {new Date().getFullYear()}</span>
            <OrganizerLink />
          </div>
        </footer>
      </div>
  )
}
