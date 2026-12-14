// Recorte e compressão de imagens no navegador. A geometria é pura (testada); o desenho no canvas fica em `cropToWebp`.

export type CropView = { vw: number; vh: number; iw: number; ih: number; zoom: number; ox: number; oy: number }
export type CropRect = { x: number; y: number; w: number; h: number }

/** Escala que faz a imagem cobrir a janela de recorte (zoom 1). */
export const baseScale = (v: Pick<CropView, 'vw' | 'vh' | 'iw' | 'ih'>) => Math.max(v.vw / v.iw, v.vh / v.ih)

/** Posição (canto da imagem na janela) que mantém a janela sempre coberta pela imagem. */
export function clampOffset(v: CropView): { ox: number; oy: number } {
  const scale = baseScale(v) * v.zoom
  const minX = v.vw - v.iw * scale
  const minY = v.vh - v.ih * scale
  return { ox: Math.min(0, Math.max(minX, v.ox)), oy: Math.min(0, Math.max(minY, v.oy)) }
}

/** Região da imagem original que aparece na janela. */
export function cropRect(v: CropView): CropRect {
  const scale = baseScale(v) * v.zoom
  const { ox, oy } = clampOffset(v)
  return { x: 0 - ox / scale, y: 0 - oy / scale, w: v.vw / scale, h: v.vh / scale }
}

/** Troca de zoom mantendo o centro da janela no mesmo ponto da imagem. */
export function zoomAround(v: CropView, zoom: number): { ox: number; oy: number } {
  const before = baseScale(v) * v.zoom
  const after = baseScale(v) * zoom
  const cx = (v.vw / 2 - v.ox) / before
  const cy = (v.vh / 2 - v.oy) / before
  return clampOffset({ ...v, zoom, ox: v.vw / 2 - cx * after, oy: v.vh / 2 - cy * after })
}

/** Reduz para caber no lado máximo, sem ampliar. */
export function fitSize(w: number, h: number, maxSide: number): { width: number; height: number } {
  const k = Math.min(1, maxSide / Math.max(w, h))
  return { width: Math.max(1, Math.round(w * k)), height: Math.max(1, Math.round(h * k)) }
}

export type CroppedImage = { blob: Blob; width: number; height: number }

function toBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/webp', quality))
}

/**
 * Recorta, reduz e grava em WebP (mantém transparência). Se passar de `maxBytes`, baixa a qualidade e, por fim, o tamanho,
 * até caber. Devolve null se o navegador não souber gerar WebP.
 */
export async function cropToWebp(source: ImageBitmap, rect: CropRect, maxSide: number, maxBytes: number): Promise<CroppedImage | null> {
  let { width, height } = fitSize(rect.w, rect.h, maxSide)
  for (let attempt = 0; attempt < 6; attempt++) {
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')
    if (!ctx) return null
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(source, rect.x, rect.y, rect.w, rect.h, 0, 0, width, height)
    for (const quality of [0.85, 0.75, 0.6, 0.45]) {
      const blob = await toBlob(canvas, quality)
      if (!blob || blob.type !== 'image/webp') return null
      if (blob.size <= maxBytes) return { blob, width, height }
    }
    width = Math.max(1, Math.round(width * 0.8))
    height = Math.max(1, Math.round(height * 0.8))
  }
  return null
}

/** Arquivo em base64, sem o prefixo `data:`. */
export function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '')
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })
}
