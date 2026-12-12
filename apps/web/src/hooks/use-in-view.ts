import { useCallback, useEffect, useState, type RefObject } from 'react'
import { prefersReducedMotion } from '@/hooks/use-reduced-motion-after-mount'

/**
 * Revelar ao rolar (A4 a A6) sem biblioteca: o servidor entrega tudo visível; só depois da hidratação o bloco abaixo
 * da dobra recebe `data-reveal="hidden"` e passa a `shown` ao entrar na tela (uma vez). Sem JS ou com movimento
 * reduzido nada é escondido. O estilo fica em `globals.css` (`.ba-reveal`, `.ba-stagger`, `.ba-draw`).
 */
export function useReveal(amount = 0.3) {
  return useCallback(
    (el: HTMLElement | SVGElement | null) => {
      if (!el || prefersReducedMotion() || el.getBoundingClientRect().top < window.innerHeight) return
      el.dataset.reveal = 'hidden'
      const io = new IntersectionObserver(
        ([entry]) => {
          if (!entry?.isIntersecting) return
          el.dataset.reveal = 'shown'
          io.disconnect()
        },
        { threshold: amount },
      )
      io.observe(el)
      return () => io.disconnect()
    },
    [amount],
  )
}

/** `true` enquanto o elemento está visível (liga e desliga, para pausar demonstrações fora da tela). */
export function useInView(ref: RefObject<Element | null>, amount: number): boolean {
  const [inView, setInView] = useState(false)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const io = new IntersectionObserver(([entry]) => setInView(!!entry?.isIntersecting), { threshold: amount })
    io.observe(el)
    return () => io.disconnect()
  }, [ref, amount])
  return inView
}
