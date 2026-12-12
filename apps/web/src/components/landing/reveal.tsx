'use client'

import type { ReactNode } from 'react'
import { useReveal } from '@/hooks/use-in-view'

/** A4 (bloco sobe 24 px) e A5 (`as="ol"` com `--i` nos `li`: passos em sequência), em CSS. */
export function Reveal({ children, className, as: Tag = 'div', stagger }: { children: ReactNode; className?: string; as?: 'div' | 'ol'; stagger?: boolean }) {
  const ref = useReveal()
  return (
    <Tag ref={ref} className={`${stagger ? 'ba-stagger' : 'ba-reveal'} ${className ?? ''}`}>
      {children}
    </Tag>
  )
}
