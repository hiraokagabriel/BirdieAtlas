import { useEffect, useState } from 'react'
import { useReducedMotion } from 'motion/react'

/**
 * `useReducedMotion` lê a preferência já no primeiro render do navegador, mas o servidor não a conhece.
 * Se o texto depende dela, a hidratação diverge (React #418). Este hook devolve `false` até montar.
 */
export function useReducedMotionAfterMount(): boolean {
  const reduce = useReducedMotion()
  const [mounted, setMounted] = useState(false)
  useEffect(() => setMounted(true), [])
  return mounted && !!reduce
}
