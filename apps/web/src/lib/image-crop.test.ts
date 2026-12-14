import { describe, expect, it } from 'vitest'
import { baseScale, clampOffset, cropRect, fitSize, zoomAround, type CropView } from './image-crop'

const view = (o: Partial<CropView> = {}): CropView => ({ vw: 200, vh: 200, iw: 400, ih: 800, zoom: 1, ox: 0, oy: 0, ...o })

describe('cropRect', () => {
  it('zoom 1 cobre a janela com a imagem inteira na menor dimensão', () => {
    const v = view()
    expect(baseScale(v)).toBe(0.5)
    expect(cropRect(v)).toEqual({ x: 0, y: 0, w: 400, h: 400 })
  })
  it('arrastar para cima mostra a parte de baixo da imagem', () => {
    expect(cropRect(view({ oy: -150 }))).toEqual({ x: 0, y: 300, w: 400, h: 400 })
  })
  it('zoom 2 mostra metade da região', () => {
    expect(cropRect(view({ zoom: 2 }))).toEqual({ x: 0, y: 0, w: 200, h: 200 })
  })
})

describe('clampOffset', () => {
  it('não deixa a janela sair da imagem', () => {
    expect(clampOffset(view({ ox: 50, oy: 50 }))).toEqual({ ox: 0, oy: 0 })
    expect(clampOffset(view({ ox: -500, oy: -5000 }))).toEqual({ ox: 0, oy: -200 })
  })
})

describe('zoomAround', () => {
  it('mantém o centro da janela no mesmo ponto da imagem', () => {
    const v = view({ zoom: 1, oy: -100 })
    const before = cropRect(v)
    const center = { x: before.x + before.w / 2, y: before.y + before.h / 2 }
    const next = zoomAround(v, 2)
    const after = cropRect({ ...v, zoom: 2, ...next })
    expect(after.x + after.w / 2).toBeCloseTo(center.x, 5)
    expect(after.y + after.h / 2).toBeCloseTo(center.y, 5)
  })
})

describe('fitSize', () => {
  it('reduz pelo maior lado e nunca amplia', () => {
    expect(fitSize(2000, 1000, 512)).toEqual({ width: 512, height: 256 })
    expect(fitSize(100, 50, 512)).toEqual({ width: 100, height: 50 })
  })
})
