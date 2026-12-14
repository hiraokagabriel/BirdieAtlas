'use client'

import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { Loader2 } from 'lucide-react'
import { IMAGE_MAX_BYTES } from '@birdie-atlas/validators'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Field, FIELD_CONTROL_CLASS } from '@/components/ui/field'
import { baseScale, clampOffset, cropRect, cropToWebp, zoomAround, type CroppedImage, type CropView } from '@/lib/image-crop'

export type CropAspect = { label: string; value: number }

type Props = {
  open: boolean
  onClose: () => void
  title: string
  aspects: readonly CropAspect[]
  /** Maior lado da imagem final, em pixels. */
  maxSide: number
  onDone: (image: CroppedImage) => void | Promise<void>
}

const VIEW_WIDTH = 280
const STEP = 12

/**
 * Escolhe uma imagem, recorta (arrastar, setas do teclado e zoom) e entrega em WebP já comprimido.
 * Tudo no navegador: nada é enviado antes de confirmar.
 */
export function ImageCropDialog({ open, onClose, title, aspects, maxSide, onDone }: Props) {
  const [bitmap, setBitmap] = useState<ImageBitmap | null>(null)
  const [url, setUrl] = useState<string | null>(null)
  const [aspect, setAspect] = useState(aspects[0]!.value)
  const [zoom, setZoom] = useState(1)
  const [offset, setOffset] = useState({ ox: 0, oy: 0 })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const drag = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null)

  const vw = VIEW_WIDTH
  const vh = Math.round(VIEW_WIDTH / aspect)
  const view: CropView | null = bitmap ? { vw, vh, iw: bitmap.width, ih: bitmap.height, zoom, ...offset } : null

  // Limpa tudo ao fechar.
  useEffect(() => {
    if (open) return
    setBitmap(null)
    setZoom(1)
    setOffset({ ox: 0, oy: 0 })
    setError(null)
    setBusy(false)
  }, [open])
  useEffect(() => () => { if (url) URL.revokeObjectURL(url) }, [url])

  async function pick(file: File | undefined) {
    if (!file) return
    setError(null)
    try {
      const next = await createImageBitmap(file, { imageOrientation: 'from-image' })
      setUrl(URL.createObjectURL(file))
      setBitmap(next)
      setZoom(1)
      setOffset({ ox: 0, oy: 0 })
    } catch {
      setError('Não consegui abrir esse arquivo. Use uma imagem PNG, JPEG ou WebP.')
    }
  }

  function move(ox: number, oy: number) {
    if (!view) return
    setOffset(clampOffset({ ...view, ox, oy }))
  }
  function changeAspect(value: number) {
    setAspect(value)
    setZoom(1)
    setOffset({ ox: 0, oy: 0 })
  }
  function changeZoom(value: number) {
    if (!view) return
    setZoom(value)
    setOffset(zoomAround(view, value))
  }
  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId)
    drag.current = { x: e.clientX, y: e.clientY, ox: offset.ox, oy: offset.oy }
  }
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (drag.current) move(drag.current.ox + e.clientX - drag.current.x, drag.current.oy + e.clientY - drag.current.y)
  }
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const delta: Record<string, [number, number]> = { ArrowLeft: [STEP, 0], ArrowRight: [-STEP, 0], ArrowUp: [0, STEP], ArrowDown: [0, -STEP] }
    const d = delta[e.key]
    if (!d) return
    e.preventDefault()
    move(offset.ox + d[0], offset.oy + d[1])
  }

  async function confirm() {
    if (!bitmap || !view) return
    setBusy(true)
    setError(null)
    try {
      const out = await cropToWebp(bitmap, cropRect(view), maxSide, IMAGE_MAX_BYTES)
      if (!out) {
        setError('Não foi possível comprimir a imagem. Tente uma imagem menor ou outro navegador.')
        return
      }
      await onDone(out)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível enviar a imagem.')
    } finally {
      setBusy(false)
    }
  }

  const scale = view ? baseScale(view) * zoom : 1

  return (
    <Dialog open={open} onOpenChange={(value) => !value && !busy && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>Escolha a imagem, enquadre e confirme. Ela é recortada e comprimida aqui, antes de ser enviada.</DialogDescription>
        </DialogHeader>

        <Field label="Imagem" hint="PNG, JPEG ou WebP. PNG e WebP mantêm o fundo transparente.">
          {(props) => (
            <input {...props} type="file" accept="image/png,image/jpeg,image/webp" className={FIELD_CONTROL_CLASS} onChange={(e) => void pick(e.target.files?.[0])} />
          )}
        </Field>

        {bitmap && view && (
          <div className="space-y-3">
            {aspects.length > 1 && (
              <Field label="Proporção">
                {(props) => (
                  <select {...props} value={aspect} className={`${FIELD_CONTROL_CLASS} cursor-pointer`} onChange={(e) => changeAspect(Number(e.target.value))}>
                    {aspects.map((a) => <option key={a.value} value={a.value}>{a.label}</option>)}
                  </select>
                )}
              </Field>
            )}
            <div className="flex justify-center">
              <div
                role="group"
                aria-label="Área de recorte"
                aria-describedby="crop-help"
                tabIndex={0}
                onPointerDown={onPointerDown}
                onPointerMove={onPointerMove}
                onPointerUp={() => { drag.current = null }}
                onPointerCancel={() => { drag.current = null }}
                onKeyDown={onKeyDown}
                style={{ width: vw, height: vh, touchAction: 'none' }}
                className="relative cursor-grab overflow-hidden rounded-lg border border-border bg-[repeating-conic-gradient(var(--muted)_0%_25%,transparent_0%_50%)] [background-size:16px_16px] outline-none focus-visible:ring-2 focus-visible:ring-ring active:cursor-grabbing"
              >
                {/* eslint-disable-next-line @next/next/no-img-element -- pré-visualização local (blob:) */}
                <img
                  src={url ?? ''}
                  alt=""
                  draggable={false}
                  style={{ width: view.iw * scale, height: view.ih * scale, transform: `translate(${offset.ox}px, ${offset.oy}px)` }}
                  className="pointer-events-none absolute left-0 top-0 max-w-none select-none"
                />
              </div>
            </div>
            <p id="crop-help" className="text-center text-xs text-muted-foreground">Arraste a imagem ou use as setas do teclado para enquadrar.</p>
            <Field label="Zoom">
              {(props) => (
                <input {...props} type="range" min={1} max={4} step={0.05} value={zoom} onChange={(e) => changeZoom(Number(e.target.value))} className="w-full accent-primary" />
              )}
            </Field>
          </div>
        )}

        {error && <p role="alert" className="text-sm font-medium text-destructive">{error}</p>}

        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={busy}>Cancelar</Button>
          <Button onClick={() => void confirm()} disabled={!bitmap || busy}>
            {busy ? <><Loader2 className="size-4 animate-spin" aria-hidden="true" />Comprimindo...</> : 'Usar este recorte'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
