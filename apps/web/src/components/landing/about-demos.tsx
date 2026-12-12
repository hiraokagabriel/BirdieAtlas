'use client'

import { useEffect, useRef, useState } from 'react'
import { m, useInView, useReducedMotion } from 'motion/react'
import { useReducedMotionAfterMount } from '@/hooks/use-reduced-motion-after-mount'
import { cn } from '@/lib/utils'

// Demonstrações da landing (docs/PLANO_LANDING.md, 6.2 e 7.3: A6, A7, A8). Dados fictícios e fixos; altura reservada
// para não haver pulo de layout. Movimento reduzido: tudo já no estado final.

const EASE = [0.22, 1, 0.36, 1] as const

function DemoFrame({ label, children, className }: { label: string; children: React.ReactNode; className?: string }) {
  return (
    <figure role="img" aria-label={label} className={cn('rounded-lg border border-border bg-card p-4', className)}>
      <div aria-hidden="true">{children}</div>
      <figcaption aria-hidden="true" className="mt-3 text-xs text-muted-foreground">Exemplo com dados fictícios</figcaption>
    </figure>
  )
}

/** Roda `tick` a cada `ms` só com o bloco visível e a aba em primeiro plano. Sem movimento: nunca roda. */
function useVisibleTicker(ms: number, enabled: boolean) {
  const ref = useRef<HTMLDivElement>(null)
  const inView = useInView(ref, { amount: 0.4 })
  const [t, setT] = useState(0)
  useEffect(() => {
    if (!enabled || !inView) return
    const id = window.setInterval(() => {
      if (!document.hidden) setT((v) => v + 1)
    }, ms)
    return () => window.clearInterval(id)
  }, [enabled, inView, ms])
  return { ref, t, inView }
}

// ---------------------------------------------------------------------------
// A6: chave de 4 atletas; os conectores se desenham rodada por rodada.
// ---------------------------------------------------------------------------
const BOXES = [
  { x: 0, y: 16, name: 'Marina Souza', round: 0 },
  { x: 0, y: 44, name: 'Paula Reis', round: 0 },
  { x: 0, y: 96, name: 'Clara Nunes', round: 0 },
  { x: 0, y: 124, name: 'Dani Prado', round: 0 },
  { x: 130, y: 30, name: 'Marina Souza', round: 1 },
  { x: 130, y: 110, name: 'Clara Nunes', round: 1 },
  { x: 260, y: 70, name: 'Marina Souza', round: 2, champion: true },
]
const LINES = [
  { d: 'M100 28H115V56H100M115 42H130M100 108H115V136H100M115 122H130', round: 1 },
  { d: 'M230 42H245V122H230M245 82H260', round: 2 },
]

export function DemoBracket() {
  const reduce = useReducedMotion()
  return (
    <DemoFrame label="Exemplo de chave de eliminação simples com quatro atletas, da semifinal ao campeão.">
      <m.svg
        viewBox="0 0 360 160"
        className="h-auto w-full"
        initial={reduce ? false : 'hidden'}
        whileInView="show"
        viewport={{ once: true, amount: 0.4 }}
      >
        {LINES.map((l) => (
          <m.path
            key={l.d}
            d={l.d}
            fill="none"
            strokeWidth="1.5"
            className="stroke-court-line"
            style={{ stroke: 'var(--primary)', opacity: 0.55 }}
            variants={{ hidden: { pathLength: 0 }, show: { pathLength: 1, transition: { delay: 0.3 * l.round, duration: 0.3, ease: EASE } } }}
          />
        ))}
        {BOXES.map((b) => (
          <m.g
            key={`${b.x}-${b.y}`}
            variants={{ hidden: { opacity: 0 }, show: { opacity: 1, transition: { delay: 0.3 * b.round, duration: 0.3 } } }}
          >
            <rect x={b.x} y={b.y} width="100" height="24" rx="4" className={b.champion ? 'fill-primary' : 'fill-muted'} />
            <text x={b.x + 8} y={b.y + 16} fontSize="11" fontWeight="600" className={b.champion ? 'fill-primary-foreground' : 'fill-foreground'}>
              {b.name}
            </text>
          </m.g>
        ))}
      </m.svg>
    </DemoFrame>
  )
}

// ---------------------------------------------------------------------------
// A7: placar que soma 1 ponto a cada 1,5 s (21 a 17 ao final), só com o bloco visível.
// ---------------------------------------------------------------------------
const SEQUENCE: ('a' | 'b')[] = (() => {
  const out: ('a' | 'b')[] = []
  let a = 0
  for (let i = 0; i < 38; i++) {
    const target = Math.round(((i + 1) * 21) / 38)
    if (target > a) { out.push('a'); a++ } else out.push('b')
  }
  return out
})()
const START = 26
const scoreAt = (n: number) => ({ a: SEQUENCE.slice(0, n).filter((s) => s === 'a').length, b: SEQUENCE.slice(0, n).filter((s) => s === 'b').length })

export function DemoScore() {
  const reduce = useReducedMotionAfterMount()
  const { ref, t } = useVisibleTicker(1500, !reduce)
  // Soma de START até 38 e segura o placar final por 3 batidas antes de recomeçar.
  const n = reduce ? 38 : Math.min(START + (t % 15), 38)
  const { a, b } = scoreAt(n)
  return (
    <div ref={ref}>
      <DemoFrame label="Exemplo de placar ao vivo: Marina Souza 21 a 17 sobre Paula Reis.">
        <p className="mb-3 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Quadra 3 · Semifinal</p>
        {[
          { name: 'Marina Souza', score: a, lead: a >= b },
          { name: 'Paula Reis', score: b, lead: b > a },
        ].map((row) => (
          <div key={row.name} className="flex items-center justify-between border-t border-border py-2 first:border-t-0">
            <span className={cn('text-lg', row.lead ? 'font-bold' : 'text-muted-foreground')}>{row.name}</span>
            <m.span
              key={row.score}
              initial={reduce ? false : { opacity: 0.2, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.15, ease: EASE }}
              className={cn('font-heading text-4xl font-bold tabular-nums', row.lead ? 'text-primary' : 'text-muted-foreground')}
            >
              {row.score}
            </m.span>
          </div>
        ))}
      </DemoFrame>
    </div>
  )
}

// ---------------------------------------------------------------------------
// A8: duas linhas trocam de posição uma vez (deslocamento em y; `layout` exigiria domMax).
// ---------------------------------------------------------------------------
const ROW_H = 44
const RANKING = [
  { name: 'Marina Souza', before: 980, after: 980 },
  { name: 'Clara Nunes', before: 940, after: 940 },
  { name: 'Paula Reis', before: 905, after: 965 },
  { name: 'Dani Prado', before: 870, after: 870 },
  { name: 'Lia Campos', before: 820, after: 820 },
]

export function DemoRanking() {
  const reduce = useReducedMotionAfterMount()
  const { ref, t } = useVisibleTicker(1600, !reduce)
  const done = reduce || t >= 1
  const rows = RANKING.map((r) => ({ ...r, points: done ? r.after : r.before }))
  const order = [...rows].sort((x, y) => y.points - x.points).map((r) => r.name)
  return (
    <div ref={ref}>
      <DemoFrame label="Exemplo de ranking: Paula Reis soma pontos de um torneio e sobe para o 2º lugar.">
        <ol className="relative" style={{ height: ROW_H * RANKING.length }}>
          {rows.map((r) => {
            const pos = order.indexOf(r.name)
            return (
              <m.li
                key={r.name}
                initial={false}
                animate={{ y: pos * ROW_H }}
                transition={{ duration: reduce ? 0 : 0.4, ease: EASE }}
                className="absolute inset-x-0 top-0 flex items-center gap-3 border-b border-border"
                style={{ height: ROW_H }}
              >
                <span className="w-6 font-heading text-lg font-bold tabular-nums text-muted-foreground">{pos + 1}º</span>
                <span className="flex-1 font-medium">{r.name}</span>
                <span className="font-heading text-lg font-bold tabular-nums">{r.points}</span>
              </m.li>
            )
          })}
        </ol>
      </DemoFrame>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Pódio (imagem pronta para redes sociais), estático.
// ---------------------------------------------------------------------------
const PODIUM = [
  { place: '2º', name: 'Clara Nunes', h: 72, tone: 'bg-medal-silver text-medal-silver-foreground' },
  { place: '1º', name: 'Marina Souza', h: 104, tone: 'bg-medal-gold text-medal-gold-foreground' },
  { place: '3º', name: 'Paula Reis', h: 52, tone: 'bg-medal-bronze text-medal-bronze-foreground' },
]

export function DemoPodium() {
  return (
    <DemoFrame label="Exemplo de imagem de pódio: Marina Souza em 1º, Clara Nunes em 2º e Paula Reis em 3º.">
      <p className="mb-3 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Simples feminino · Pódio</p>
      <div className="flex items-end justify-center gap-2">
        {PODIUM.map((p) => (
          <div key={p.place} className="flex w-1/3 flex-col items-center gap-1 text-center">
            <span className="text-sm font-medium leading-tight">{p.name}</span>
            <div className={cn('flex w-full items-start justify-center rounded-t-md pt-2 font-heading text-2xl font-bold', p.tone)} style={{ height: p.h }}>
              {p.place}
            </div>
          </div>
        ))}
      </div>
    </DemoFrame>
  )
}

// ---------------------------------------------------------------------------
// Guia do modo público (docs/PLANO_LANDING.md, 5.2.1): campo digitando um nome e a lista de resultados aparecendo.
// ---------------------------------------------------------------------------
const SEARCH_NAME = 'Marina'
const SEARCH_HITS = [
  { name: 'Marina Souza', meta: 'Código 1042 · Clube Pinheiros' },
  { name: 'Marina Lopes', meta: 'Código 2218 · Clube Ipiranga' },
]

export function DemoSearch() {
  const reduce = useReducedMotionAfterMount()
  const { ref, t } = useVisibleTicker(350, !reduce)
  // Digita 6 letras, mostra os resultados por ~4 s e recomeça.
  const step = t % 20
  const typed = reduce ? SEARCH_NAME : SEARCH_NAME.slice(0, Math.min(step, SEARCH_NAME.length))
  const showHits = reduce || step > SEARCH_NAME.length
  return (
    <div ref={ref}>
      <DemoFrame label="Exemplo de busca: ao digitar Marina, aparecem os atletas Marina Souza e Marina Lopes.">
        <div className="flex h-11 items-center rounded-md border border-border bg-background px-3 text-base">
          {typed || <span className="text-muted-foreground">Nome ou código</span>}
          {!reduce && typed.length < SEARCH_NAME.length && <span className="ml-px h-5 w-px animate-pulse bg-foreground" />}
        </div>
        {/* Altura reservada: os resultados entram sem empurrar o resto. */}
        <ul className="mt-2 divide-y divide-border rounded-md border border-border" style={{ minHeight: 2 * 56 + 2 }}>
          {showHits &&
            SEARCH_HITS.map((h, i) => (
              <m.li
                key={h.name}
                initial={reduce ? false : { opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.2, delay: i * 0.1, ease: EASE }}
                className="px-4 py-2"
              >
                <span className="block font-medium">{h.name}</span>
                <span className="block text-xs text-muted-foreground">{h.meta}</span>
              </m.li>
            ))}
        </ul>
      </DemoFrame>
    </div>
  )
}
