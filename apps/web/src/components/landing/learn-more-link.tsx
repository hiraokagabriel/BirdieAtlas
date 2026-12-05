'use client'

import { useReducedMotion } from 'motion/react'
import { LANDING_ABOUT_ID } from '@/components/landing/ids'

/** "ou conheça o BirdieAtlas ↓": rola até o primeiro bloco e move o foco para o título dele. */
export function LearnMoreLink() {
  const reduce = useReducedMotion()
  return (
    <a
      href={`#${LANDING_ABOUT_ID}-titulo`}
      onClick={(e) => {
        e.preventDefault()
        const title = document.getElementById(`${LANDING_ABOUT_ID}-titulo`)
        if (!title) return
        title.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' })
        title.focus({ preventScroll: true })
      }}
      className="inline-flex min-h-11 items-center gap-1 rounded-md px-2 text-sm font-semibold text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
    >
      ou conheça o BirdieAtlas <span aria-hidden="true">↓</span>
    </a>
  )
}
