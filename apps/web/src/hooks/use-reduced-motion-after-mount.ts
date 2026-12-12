import { useSyncExternalStore } from 'react'

const QUERY = '(prefers-reduced-motion: reduce)'

function subscribe(onChange: () => void) {
  const mq = window.matchMedia(QUERY)
  mq.addEventListener('change', onChange)
  return () => mq.removeEventListener('change', onChange)
}

/** `prefers-reduced-motion` sem divergir do HTML do servidor: no servidor e na hidratação vale `false`; o valor real entra logo depois (evita o erro #418). */
export function useReducedMotionAfterMount(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(QUERY).matches,
    () => false,
  )
}

/** Leitura pontual, para handlers e efeitos (nunca durante a renderização). */
export function prefersReducedMotion(): boolean {
  return window.matchMedia(QUERY).matches
}
