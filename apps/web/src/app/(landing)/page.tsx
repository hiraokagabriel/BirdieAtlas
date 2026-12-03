import type { Metadata } from 'next'
import { BrandMark } from '@/components/shared/brand-mark'
import { MAIN_CONTENT_ID, SkipLink } from '@/components/shared/skip-link'
import { ThemeToggle } from '@/components/shared/theme-toggle'
import { LANDING_ABOUT_ID, LANDING_CARD_ID } from '@/components/landing/ids'
import { LandingCard } from '@/components/landing/landing-card'
import { LandingMotion } from '@/components/landing/landing-motion'
import { LearnMoreLink } from '@/components/landing/learn-more-link'
import { ProfileList } from '@/components/landing/profile-list'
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
}

export default async function LandingPage() {
  const tenants = await loadTenantList()
  return (
    <LandingMotion>
      <div className="min-h-screen bg-background">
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
          <ProfileList />
          {/* Frase provisória até a fatia L4 (blocos de apresentação). */}
          <section aria-labelledby={`${LANDING_ABOUT_ID}-titulo`} className="scroll-mt-4 space-y-3 py-16">
            <h2 id={`${LANDING_ABOUT_ID}-titulo`} tabIndex={-1} className="text-3xl focus:outline-none">
              O que faz
            </h2>
            <p className="max-w-2xl text-muted-foreground">Inscrições, chaves, agenda, placar ao vivo e ranking de torneios de badminton num lugar só.</p>
          </section>
        </main>
        <footer className="border-t border-border">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-6 px-4 py-2 text-sm text-muted-foreground">
            <span>BirdieAtlas · {new Date().getFullYear()}</span>
            <a href={`#${LANDING_CARD_ID}`} className="inline-flex min-h-11 items-center rounded-md px-2 font-semibold transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
              Área do organizador
            </a>
          </div>
        </footer>
      </div>
    </LandingMotion>
  )
}
