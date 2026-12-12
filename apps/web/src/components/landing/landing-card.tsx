'use client'

import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react'
import Link from 'next/link'
import { AthletePath } from '@/components/landing/athlete-path'
import { LANDING_CARD_ID } from '@/components/landing/ids'
import { MemberPath } from '@/components/landing/member-path'
import { ROWS, ROW_LINK } from '@/components/public/rows'
import { PublicGuide } from '@/components/landing/public-guide'
import { Button } from '@/components/ui/button'
import { useReducedMotionAfterMount } from '@/hooks/use-reduced-motion-after-mount'
import { LANDING_CHOICE_ATTR, LANDING_CHOICE_KEY, LANDING_OPEN_MEMBER_EVENT, parseLandingChoice, reservedCardHeights, type LandingChoice } from '@/lib/landing'
import { profilePath } from '@/lib/profile'
import type { Tenant } from '@/lib/public-data'
import { cn } from '@/lib/utils'

const BIG_BUTTON = 'h-auto min-h-14 w-full text-base'
/** A3: 250 ms no total, metade para sair e metade para entrar (as classes `ba-swap*` de `globals.css` usam os mesmos 125 ms). */
const SWAP_MS = 125
/** Respiro do wrapper (`-m-1 p-1`, 4 px por lado): `height` é border-box, então entra na conta (senão corta a base). */
const WRAP_PADDING = 8

type View = 'start' | LandingChoice
const ANNOUNCE: Record<LandingChoice, string> = { athlete: 'Resultados', member: 'Acesso para membros' }

function readChoice(): View {
  try {
    return parseLandingChoice(localStorage.getItem(LANDING_CHOICE_KEY)) ?? 'start'
  } catch {
    return 'start'
  }
}

function writeChoice(choice: LandingChoice | null) {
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
 * animada em `height` por transição CSS. Tudo em CSS, sem Motion (7.3).
 * O servidor sempre renderiza o estado inicial; a escolha guardada é lida depois da hidratação (5.4). Antes disso, um script inline marca o <html> (`LANDING_CHOICE_ATTR`) e o CSS esconde o start e reserva a altura.
 */
export function LandingCard({ initialTenants }: { initialTenants: Tenant[] | null }) {
  const reduce = useReducedMotionAfterMount()
  const [view, setView] = useState<View>('start')
  const [shown, setShown] = useState<View>('start')
  const [entering, setEntering] = useState(false)
  const [instant, setInstant] = useState(false)
  const [announce, setAnnounce] = useState('')
  const [height, setHeight] = useState<number | 'auto'>('auto')
  const pendingFocus = useRef<'back' | LandingChoice | null>(null)
  const backEl = useRef<HTMLButtonElement | null>(null)
  const viewRef = useRef<View>('start')
  const content = useRef<HTMLDivElement>(null)

  useEffect(() => {
    // Restaura a escolha guardada, sem animação e sem roubar o foco.
    const saved = readChoice()
    if (saved !== 'start') {
      setInstant(true)
      setView(saved)
    } else {
      // Sem escolha válida (storage limpo em outra aba, valor inválido): o atributo do <html> não pode manter o start escondido.
      document.documentElement.removeAttribute(LANDING_CHOICE_ATTR)
    }
  }, [])

  useEffect(() => {
    viewRef.current = view
  }, [view])

  useEffect(() => {
    const el = content.current
    if (!el) return
    const observer = new ResizeObserver(() => setHeight(el.offsetHeight + WRAP_PADDING))
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  const open = useCallback((choice: LandingChoice) => {
    pendingFocus.current = 'back'
    setInstant(false)
    writeChoice(choice)
    setAnnounce(ANNOUNCE[choice])
    setView(choice)
  }, [])
  const back = () => {
    pendingFocus.current = view === 'start' ? null : view
    setInstant(false)
    writeChoice(null)
    // O script do servidor marcou a escolha no <html> (esconde o start até hidratar): sem escolha o start volta a aparecer.
    document.documentElement.removeAttribute(LANDING_CHOICE_ATTR)
    setAnnounce('')
    setView('start')
  }

  // Rodapé: abre o caminho de membros, rola até o cartão e leva o foco ao "← voltar".
  useEffect(() => {
    const onOpenMember = (ev: Event) => {
      ev.preventDefault()
      document.getElementById(LANDING_CARD_ID)?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' })
      if (viewRef.current === 'member') backEl.current?.focus({ preventScroll: true })
      else open('member')
    }
    window.addEventListener(LANDING_OPEN_MEMBER_EVENT, onOpenMember)
    return () => window.removeEventListener(LANDING_OPEN_MEMBER_EVENT, onOpenMember)
  }, [open, reduce])

  const backRef = useCallback((el: HTMLButtonElement | null) => {
    backEl.current = el
    if (el && pendingFocus.current === 'back') {
      pendingFocus.current = null
      el.focus({ preventScroll: true })
    }
  }, [])
  // Refs estáveis: um ref novo a cada render seria chamado de novo (null e depois o elemento) e roubaria o foco.
  const athleteOpenerRef = useCallback((el: HTMLButtonElement | null) => {
    if (el && pendingFocus.current === 'athlete') {
      pendingFocus.current = null
      el.focus()
    }
  }, [])
  const memberOpenerRef = useCallback((el: HTMLButtonElement | null) => {
    if (el && pendingFocus.current === 'member') {
      pendingFocus.current = null
      el.focus()
    }
  }, [])

  const swap = reduce || instant ? 0 : SWAP_MS
  // O guia monta quando o navegador estiver ocioso: a busca e os perfis do cartão têm prioridade no mesmo gesto.
  const [guideReady, setGuideReady] = useState(false)
  useEffect(() => {
    if (view !== 'athlete') {
      setGuideReady(false)
      return
    }
    const id = window.setTimeout(() => setGuideReady(true), 300)
    return () => window.clearTimeout(id)
  }, [view])
  // Sai o conteúdo antigo (125 ms) e só então entra o novo; sem animação a troca é imediata.
  useEffect(() => {
    if (shown === view) return
    if (!swap) {
      setEntering(false)
      setShown(view)
      return
    }
    const id = window.setTimeout(() => {
      setEntering(true)
      setShown(view)
    }, swap)
    return () => window.clearTimeout(id)
  }, [view, shown, swap])
  const current = swap ? shown : view
  const reserved = reservedCardHeights(initialTenants?.length ?? 0)
  const bodyStyle = {
    height,
    transition: swap ? `height ${swap}ms ease-in-out` : undefined,
    ...(reserved && { '--landing-athlete-h': `${reserved.athlete}px`, '--landing-member-h': `${reserved.member}px` }),
  } as CSSProperties
  const leaving = swap > 0 && shown !== view
  return (
    <>
    <div id={LANDING_CARD_ID} className="ba-card-in w-full max-w-md scroll-mt-24">
      <div className="ba-float rounded-2xl border border-border bg-card p-6 shadow-raised md:p-8">
        <p className="sr-only" aria-live="polite">
          {announce}
        </p>
        {/* Margem negativa com preenchimento: o overflow da animação de altura não corta o anel de foco. */}
        <h1 className="mb-6 text-balance text-center text-4xl">Badminton do sorteio ao pódio</h1>
        <div style={bodyStyle} className="ba-card-body -m-1 overflow-hidden p-1">
          <div ref={content}>
            <div key={current} className={cn('ba-swap', leaving ? 'ba-swap-out' : entering && 'ba-swap-in')}>
                {current === 'start' ? (
                  <div data-landing-start className="space-y-3">
                    <Button ref={athleteOpenerRef} type="button" size="lg" className={BIG_BUTTON} onClick={() => open('athlete')}>
                      Sou atleta · quero ver resultados
                    </Button>
                    <Button ref={memberOpenerRef} type="button" size="lg" variant="outline" className={BIG_BUTTON} onClick={() => open('member')}>
                      Acesso para membros BirdieAtlas
                    </Button>
                    {/* Sem JavaScript os botões não abrem nada: os perfis (já carregados no servidor) ficam como links para o admin (5.3). */}
                    {initialTenants && initialTenants.length > 0 && (
                      <noscript>
                        <h2 className="pt-2 text-sm font-semibold">Acesso para membros: escolha o perfil</h2>
                        <ul className={ROWS}>
                          {initialTenants.map((t) => (
                            <li key={t.id} className="min-w-0">
                              <Link href={profilePath(t.slug, '/admin')} className={cn('flex min-h-14 items-center px-4 py-2 font-medium', ROW_LINK)}>
                                <span className="min-w-0 break-words">{t.name}</span>
                              </Link>
                            </li>
                          ))}
                        </ul>
                      </noscript>
                    )}
                  </div>
                ) : current === 'athlete' ? (
                  <AthletePath onBack={back} backRef={backRef} initialTenants={initialTenants} />
                ) : (
                  <MemberPath onBack={back} backRef={backRef} initialTenants={initialTenants} />
                )}
            </div>
          </div>
        </div>
      </div>
    </div>
    {/* A4: o guia entra com o estado do atleta, fora do cartão; não atrasa a busca nem os perfis. O atraso de uma troca evita o salto enquanto o cartão ainda cresce. */}
    {view === 'athlete' && guideReady && (
      <div className={cn('mt-8 flex w-full justify-center', !reduce && !instant && 'ba-rise')} style={undefined}>
        <PublicGuide />
      </div>
    )}
    </>
  )
}
