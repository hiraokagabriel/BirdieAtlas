'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Pause, Play } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { useReducedMotionAfterMount } from '@/hooks/use-reduced-motion-after-mount'

// Vídeo curto de demonstração (docs/PLANO_LANDING.md, 8.3). Complementar: o texto do bloco já diz tudo.
// Arquivos em /landing/<name>.{webm,mp4,webp}. Capa ausente: mostra `fallback` ou nada (só o texto do bloco).

type Props = {
  /** Nome base dos arquivos em `public/landing`, ex.: `landing-fluxo`. */
  name: string
  /** O que o vídeo mostra, ex.: "Demonstração: sortear e publicar uma chave". */
  label: string
  /** Legenda visível sob o vídeo, ex.: "Exemplo com dados fictícios". */
  caption?: string
  /** Classes do contêiner; o espaço só existe quando há capa (sem capa o bloco some sem deixar vão). */
  className?: string
  fallback?: ReactNode
}

// play() rejeita com AbortError quando um pause() chega logo depois (rolar rápido): não é falha do vídeo.
const isAbort = (e: unknown) => e instanceof DOMException && e.name === 'AbortError'

export function LandingVideo({ name, label, caption, className, fallback = null }: Props) {
  const reduce = useReducedMotionAfterMount()
  const ref = useRef<HTMLVideoElement>(null)
  const pausedByUser = useRef(false)
  const [coverMissing, setCoverMissing] = useState(false)
  const [videoFailed, setVideoFailed] = useState(false)
  const [playing, setPlaying] = useState(false)
  const poster = `/landing/${name}.webp`

  const play = (video: HTMLVideoElement) => video.play().catch((e: unknown) => { if (!isAbort(e)) setVideoFailed(true) })

  useEffect(() => {
    const img = new Image()
    img.onerror = () => setCoverMissing(true)
    img.src = poster
    return () => { img.onerror = null }
  }, [poster])

  // Toca só visível (a menos que a pessoa tenha pausado); com movimento reduzido nunca toca sozinho.
  useEffect(() => {
    const video = ref.current
    if (!video || reduce || videoFailed) return
    const io = new IntersectionObserver(([entry]) => {
      if (!entry?.isIntersecting) video.pause()
      else if (!pausedByUser.current) void play(video)
    })
    io.observe(video)
    return () => io.disconnect()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `play` só usa setters estáveis
  }, [reduce, videoFailed])

  if (coverMissing) return <>{fallback}</>

  const action = playing ? 'Pausar' : 'Reproduzir'

  const note = [caption, videoFailed && 'Vídeo indisponível'].filter(Boolean).join(' · ')

  return (
    <div className={cn('space-y-2', className)}>
      <div className="aspect-video w-full overflow-hidden rounded-lg border border-border bg-card">
        <video
          ref={ref}
          className="size-full object-cover"
          aria-label={label}
          muted
          loop={!reduce}
          playsInline
          preload="none"
          poster={poster}
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onEnded={() => setPlaying(false)}
        >
          <source src={`/landing/${name}.webm`} type="video/webm" />
          <source src={`/landing/${name}.mp4`} type="video/mp4" onError={() => setVideoFailed(true)} />
        </video>
      </div>
      {/* Controle fora do quadro: no celular o botão cobriria um terço do vídeo. */}
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <p className="text-xs text-muted-foreground">{note}</p>
        {!videoFailed && (
          <Button
            type="button"
            variant="secondary"
            aria-label={`${action} ${label}`}
            onClick={() => {
              const video = ref.current
              if (!video) return
              pausedByUser.current = !video.paused
              if (video.paused) void play(video)
              else video.pause()
            }}
          >
            {playing ? <Pause aria-hidden="true" /> : <Play aria-hidden="true" />}
            {action}
          </Button>
        )}
      </div>
    </div>
  )
}
