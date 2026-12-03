'use client'

import { m } from 'motion/react'
import { Button } from '@/components/ui/button'
import { LANDING_CARD_ID, LANDING_PROFILES_ID } from '@/components/landing/ids'

const BIG_BUTTON = 'h-auto min-h-14 w-full text-base'

/**
 * Cartão suspenso da primeira dobra (docs/PLANO_LANDING.md, 5.1). Não bloqueia a página.
 * A1: entrada subindo 16 px em 400 ms, sem opacidade, para o h1 (LCP) já sair visível do servidor (ver 7.3).
 * A2: flutuação de 4 px, 6 s por ciclo, desligada com movimento reduzido.
 * L2 e L3 trocam o estado do cartão; por ora os botões levam à lista de perfis, logo abaixo.
 */
export function LandingCard() {
  return (
    <m.div
      id={LANDING_CARD_ID}
      initial={{ y: 16 }}
      animate={{ y: 0 }}
      transition={{ duration: 0.4, ease: 'easeOut' }}
      className="w-full max-w-md scroll-mt-24"
    >
      <m.div
        animate={{ y: [0, -4, 0] }}
        transition={{ duration: 6, ease: 'easeInOut', repeat: Infinity }}
        className="space-y-6 rounded-2xl border border-border bg-card p-6 shadow-raised md:p-8"
      >
        <h1 className="text-balance text-center text-4xl">Badminton do sorteio ao pódio</h1>
        <div className="space-y-3">
          <Button asChild size="lg" className={BIG_BUTTON}>
            <a href={`#${LANDING_PROFILES_ID}-titulo`}>Sou atleta · quero ver resultados</a>
          </Button>
          <Button asChild size="lg" variant="outline" className={BIG_BUTTON}>
            <a href={`#${LANDING_PROFILES_ID}-titulo`}>Acesso para membros BirdieAtlas</a>
          </Button>
        </div>
      </m.div>
    </m.div>
  )
}
