'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { AnimatePresence, m, useReducedMotion } from 'motion/react'
import { AthletePath } from '@/components/landing/athlete-path'
import { LANDING_CARD_ID, LANDING_PROFILES_ID } from '@/components/landing/ids'
import { Button } from '@/components/ui/button'
import { LANDING_CHOICE_KEY, parseLandingChoice } from '@/lib/landing'
import type { Tenant } from '@/lib/public-data'

const BIG_BUTTON = 'h-auto min-h-14 w-full text-base'
/** A3: 250 ms no total, metade para sair e metade para entrar. */
const SWAP_S = 0.125
/** Respiro do wrapper (`-m-1 p-1`, 4 px por lado): `height` é border-box, então entra na conta (senão corta a base). */
const WRAP_PADDING = 8

type View = 'start' | 'athlete'

function readChoice(): View {
  try {
    // 'member' só ganha caminho na fatia L3.
    return parseLandingChoice(localStorage.getItem(LANDING_CHOICE_KEY)) === 'athlete' ? 'athlete' : 'start'
  } catch {
    return 'start'
  }
}

function writeChoice(choice: 'athlete' | null) {
  try {
    if (choice) localStorage.setItem(LANDING_CHOICE_KEY, choice)
    else localStorage.removeItem(LANDING_CHOICE_KEY)
  } catch {
    // Navegador sem armazenamento: a escolha só não é lembrada.
  }
}

/**
 * Cartão suspenso da primeira dobra (docs/PLANO_LANDING.md, 5.1 e 5.2). Não bloqueia a página.
 * A1: entrada subindo 16 px em 400 ms, sem opacidade, para o h1 (LCP) já sair visível do servidor (ver 7.3).
 * A2: flutuação de 4 px, 6 s por ciclo, desligada com movimento reduzido.
 * A3: troca de estado com saída e entrada de 250 ms e altura animada. A altura é medida com ResizeObserver e
 * animada em `height` (o `layout` do Motion exige o pacote `domMax` e distorce o texto durante a troca).
 * O servidor sempre renderiza o estado inicial; a escolha guardada só é lida depois da hidratação (5.4).
 */
export function LandingCard({ initialTenants }: { initialTenants: Tenant[] | null }) {
  const reduce = useReducedMotion()
  const [view, setView] = useState<View>('start')
  const [instant, setInstant] = useState(false)
  const [announce, setAnnounce] = useState('')
  const [height, setHeight] = useState<number | 'auto'>('auto')
  const pendingFocus = useRef<'back' | 'opener' | null>(null)
  const content = useRef<HTMLDivElement>(null)

  useEffect(() => {
    // Restaura a escolha guardada, sem animação e sem roubar o foco.
    if (readChoice() === 'athlete') {
      setInstant(true)
      setView('athlete')
    }
  }, [])

  useEffect(() => {
    const el = content.current
    if (!el) return
    const observer = new ResizeObserver(() => setHeight(el.offsetHeight + WRAP_PADDING))
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  const open = () => {
    pendingFocus.current = 'back'
    setInstant(false)
    writeChoice('athlete')
    setAnnounce('Resultados')
    setView('athlete')
  }
  const back = () => {
    pendingFocus.current = 'opener'
    setInstant(false)
    writeChoice(null)
    setAnnounce('')
    setView('start')
  }

  const backRef = useCallback((el: HTMLButtonElement | null) => {
    if (el && pendingFocus.current === 'back') {
      pendingFocus.current = null
      el.focus()
    }
  }, [])
  const openerRef = useCallback((el: HTMLButtonElement | null) => {
    if (el && pendingFocus.current === 'opener') {
      pendingFocus.current = null
      el.focus()
    }
  }, [])

  const swap = reduce || instant ? 0 : SWAP_S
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
        className="rounded-2xl border border-border bg-card p-6 shadow-raised md:p-8"
      >
        <p className="sr-only" aria-live="polite">
          {announce}
        </p>
        {/* Margem negativa com preenchimento: o overflow da animação de altura não corta o anel de foco. */}
        <h1 className="mb-6 text-balance text-center text-4xl">Badminton do sorteio ao pódio</h1>
        <m.div initial={false} animate={{ height }} transition={{ duration: swap }} className="-m-1 overflow-hidden p-1">
          <div ref={content}>
            <AnimatePresence mode="wait" initial={false}>
              <m.div
                key={view}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: swap }}
              >
                {view === 'start' ? (
                  <div className="space-y-3">
                    <Button ref={openerRef} type="button" size="lg" className={BIG_BUTTON} onClick={open}>
                      Sou atleta · quero ver resultados
                    </Button>
                    <Button asChild size="lg" variant="outline" className={BIG_BUTTON}>
                      <a href={`#${LANDING_PROFILES_ID}-titulo`}>Acesso para membros BirdieAtlas</a>
                    </Button>
                  </div>
                ) : (
                  <AthletePath onBack={back} backRef={backRef} initialTenants={initialTenants} />
                )}
              </m.div>
            </AnimatePresence>
          </div>
        </m.div>
      </m.div>
    </m.div>
  )
}
