'use client'

import { useEffect, useState } from 'react'

/** Segundos de espera antes do aviso: abaixo disso é só um carregamento normal. */
const SHOW_AFTER_MS = 4000

/**
 * Aparece dentro do esqueleto de carregamento quando a API demora: no plano gratuito ela dorme sem uso e leva alguns
 * segundos para acordar. Some sozinho quando o esqueleto dá lugar ao conteúdo (o componente é desmontado).
 */
export function WakingNotice() {
  const [late, setLate] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => setLate(true), SHOW_AFTER_MS)
    return () => clearTimeout(timer)
  }, [])
  return (
    <div role="status" className="text-sm text-muted-foreground">
      {late && 'O servidor estava descansando e está acordando. Leva alguns segundos só na primeira visita, já já os dados aparecem.'}
    </div>
  )
}
