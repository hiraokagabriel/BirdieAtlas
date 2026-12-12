'use client'

import Link from 'next/link'
import type { ComponentType, ReactNode, SVGProps } from 'react'
import { m, useReducedMotion } from 'motion/react'
import { Building2, Radio, Shuffle, Users } from '@/components/icons/ba'
import { LANDING_ABOUT_ID } from '@/components/landing/ids'
import { DemoBracket, DemoPodium, DemoRanking, DemoScore } from '@/components/landing/about-demos'
import { LandingVideo } from '@/components/landing/landing-video'
import { CreateProfileDialog } from '@/components/public/create-profile-dialog'
import { Button } from '@/components/ui/button'
import { profilePath } from '@/lib/profile'
import { cn } from '@/lib/utils'

// Blocos de apresentação (docs/PLANO_LANDING.md, seção 6). A4: sobem 24 px com opacidade em 400 ms ao entrar na tela;
// movimento reduzido: já visíveis. A5: os passos acendem em sequência, 120 ms entre eles.

const EASE = [0.22, 1, 0.36, 1] as const
const EXAMPLE_PROFILE = 'fpb-sp'

function Reveal({ children, className }: { children: ReactNode; className?: string }) {
  const reduce = useReducedMotion()
  return (
    <m.div
      className={className}
      initial={reduce ? false : { opacity: 0, y: 24 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.3 }}
      transition={{ duration: 0.4, ease: EASE }}
    >
      {children}
    </m.div>
  )
}

const FEATURES: { title: string; text: string; demo: ReactNode; wide?: boolean }[] = [
  {
    title: 'Chaves em cinco formatos',
    text: 'Eliminação simples, dupla, grupos com eliminatória, todos contra todos e suíço. O sorteio respeita cabeças de chave e clubes.',
    demo: <DemoBracket />,
  },
  {
    title: 'Placar ao vivo e telão',
    text: 'O público acompanha ponto a ponto, no celular ou na TV do ginásio, sem precisar de cadastro.',
    demo: <DemoScore />,
  },
  {
    title: 'Ranking que soma tudo',
    text: 'Pontos por torneio, com regras por nível. O perfil pai soma os resultados dos filhos.',
    demo: <DemoRanking />,
  },
  {
    title: 'Imagens e PDF prontos',
    text: 'Pódio para redes sociais e chaves para imprimir, geradas a partir do próprio torneio.',
    // Gravado em 1280 px: em max-w-md (448 px) o texto ficaria com ~35% do tamanho e ilegível; ocupa a linha toda.
    wide: true,
    demo: (
      <LandingVideo
        name="landing-podio"
        label="Demonstração: baixar a imagem com os pódios do torneio"
        caption="Exemplo com dados fictícios"
        fallback={<div className="w-full max-w-md"><DemoPodium /></div>}
      />
    ),
  },
]

type Icon = ComponentType<SVGProps<SVGSVGElement> & { size?: number | string }>
const STEPS: { title: string; text: string; icon: Icon }[] = [
  { title: 'Crie o perfil', text: 'Da federação, do clube ou da organização.', icon: Building2 },
  { title: 'Importe a planilha', text: 'Atletas e inscrições, ou cadastre na tela.', icon: Users },
  { title: 'Sorteie e publique', text: 'As chaves, com cabeças de chave.', icon: Shuffle },
  { title: 'Acompanhe ao vivo', text: 'Feche o torneio com pódio e pontos.', icon: Radio },
]

export function AboutSections() {
  const reduce = useReducedMotion()
  return (
    <>
      {/* 6.1 O que faz */}
      <section aria-labelledby={`${LANDING_ABOUT_ID}-titulo`} className="scroll-mt-4 space-y-4 py-16">
        <Reveal className="space-y-4">
          <h2 id={`${LANDING_ABOUT_ID}-titulo`} tabIndex={-1} className="max-w-3xl text-3xl focus:outline-none md:text-4xl">
            Torneios de badminton, do sorteio ao pódio.
          </h2>
          <p className="max-w-2xl text-lg text-muted-foreground">
            Inscrições, chaves, agenda, placar ao vivo e ranking num lugar só, para federações, clubes e organizadores.
          </p>
        </Reveal>
        <LandingVideo
          name="landing-fluxo"
          label="Demonstração: criar a categoria, sortear e publicar a chave"
          caption="Exemplo com dados fictícios"
          className="max-w-3xl pt-4"
        />
      </section>

      {/* 6.2 O que consegue fazer: demonstração ao lado do texto, alternando o lado no computador. */}
      <section aria-labelledby="landing-recursos" className="space-y-16 pb-16">
        <h2 id="landing-recursos" className="text-3xl">O que consegue fazer</h2>
        {FEATURES.map((f, i) => (
          <Reveal key={f.title} className="grid items-center gap-6 md:grid-cols-2 md:gap-12">
            <div className={cn('space-y-2', f.wide ? 'md:col-span-2' : i % 2 === 1 && 'md:order-2')}>
              <h3 className="text-2xl">{f.title}</h3>
              <p className="max-w-md text-muted-foreground">{f.text}</p>
            </div>
            <div className={cn('w-full', f.wide ? 'md:col-span-2 md:max-w-3xl' : 'mx-auto max-w-md')}>{f.demo}</div>
          </Reveal>
        ))}
      </section>

      {/* 6.3 Como é feito */}
      <section aria-labelledby="landing-passos" className="space-y-8 pb-16">
        <h2 id="landing-passos" className="text-3xl">Como é feito</h2>
        <m.ol
          className="grid gap-6 md:grid-cols-4"
          initial={reduce ? false : 'hidden'}
          whileInView="show"
          viewport={{ once: true, amount: 0.3 }}
          variants={{ hidden: {}, show: { transition: { staggerChildren: 0.12 } } }}
        >
          {STEPS.map((s, i) => (
            <m.li
              key={s.title}
              className="space-y-2 border-t border-border pt-4"
              variants={{ hidden: { opacity: 0, y: 12 }, show: { opacity: 1, y: 0, transition: { duration: 0.3, ease: EASE } } }}
            >
              <s.icon aria-hidden="true" size={28} className="text-primary" />
              <h3 className="text-xl">
                <span className="mr-2 font-heading tabular-nums text-muted-foreground">{i + 1}.</span>
                {s.title}
              </h3>
              <p className="text-sm text-muted-foreground">{s.text}</p>
            </m.li>
          ))}
        </m.ol>
      </section>

      {/* 6.4 Chamada final */}
      <section aria-labelledby="landing-final" className="pb-20">
        <Reveal className="space-y-5 rounded-lg border border-border bg-card p-8 md:p-12">
          <h2 id="landing-final" className="text-3xl md:text-4xl">Pronto para o próximo torneio?</h2>
          <p className="max-w-xl text-muted-foreground">Crie o perfil da sua organização ou veja como um perfil de verdade funciona.</p>
          <div className="flex flex-wrap items-center gap-3">
            <CreateProfileDialog />
            <Button asChild variant="outline">
              <Link href={profilePath(EXAMPLE_PROFILE)}>Ver um perfil de exemplo</Link>
            </Button>
          </div>
        </Reveal>
      </section>
    </>
  )
}
