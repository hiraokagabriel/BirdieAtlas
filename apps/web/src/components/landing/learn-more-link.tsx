'use client'

import { prefersReducedMotion } from '@/hooks/use-reduced-motion-after-mount'
import { LANDING_ABOUT_ID } from '@/components/landing/ids'

/** "ou conheça o BirdieAtlas ↓": rola até o primeiro bloco e move o foco para o título dele. */
export function LearnMoreLink() {
  return (
    <a
      href={`#${LANDING_ABOUT_ID}-titulo`}
      onClick={(e) => {
        e.preventDefault()
        const title = document.getElementById(`${LANDING_ABOUT_ID}-titulo`)
        if (!title) return
        title.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'start' })
        title.focus({ preventScroll: true })
      }}
      className="inline-flex min-h-11 items-center gap-1 rounded-md px-2 text-sm font-semibold text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
    >
      ou conheça o BirdieAtlas <span aria-hidden="true">↓</span>
    </a>
  )
}
