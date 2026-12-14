import { deflateSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { buildImagePdf, decodePng } from './pdf-images'

function crc32(buf: Buffer): number {
  let c = ~0
  for (const byte of buf) {
    c ^= byte
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1))
  }
  return ~c >>> 0
}
const chunk = (type: string, body: Buffer) => {
  const head = Buffer.alloc(8)
  head.writeUInt32BE(body.length, 0)
  head.write(type, 4, 'ascii')
  const tail = Buffer.alloc(4)
  tail.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), body])), 0)
  return Buffer.concat([head, body, tail])
}
/** PNG de teste: `rows` já com o byte de filtro na frente de cada linha. */
function png(width: number, height: number, colorType: 2 | 6, rows: number[][]): Buffer {
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8
  ihdr[9] = colorType
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(Buffer.from(rows.flat()))),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

describe('decodePng', () => {
  it('RGB sem filtro', () => {
    const img = decodePng(png(2, 1, 2, [[0, 255, 0, 0, 0, 0, 255]]))
    expect([img.width, img.height]).toEqual([2, 1])
    expect([...img.data]).toEqual([255, 0, 0, 0, 0, 255])
  })
  it('RGBA: alfa pela metade mistura com o branco; opaco fica igual', () => {
    const img = decodePng(png(2, 1, 6, [[0, 0, 0, 0, 255, 0, 0, 0, 0]]))
    expect([...img.data]).toEqual([0, 0, 0, 255, 255, 255])
    const half = decodePng(png(1, 1, 6, [[0, 0, 0, 0, 128]]))
    expect(half.data[0]).toBeGreaterThan(125)
    expect(half.data[0]).toBeLessThan(130)
  })
  it('refaz os filtros Sub, Up, Média e Paeth', () => {
    // Imagem 2x2 RGB cujos valores reais são 10,20,30 / 11,21,31 na linha 1 e o dobro na linha 2.
    const sub = [1, 10, 20, 30, 1, 1, 1]            // linha 1 com Sub: o 2º pixel soma o 1º
    const up = [2, 10, 20, 30, 10, 20, 30]          // linha 2 com Up: soma a linha de cima
    const out = decodePng(png(2, 2, 2, [sub, up]))
    expect([...out.data]).toEqual([10, 20, 30, 11, 21, 31, 20, 40, 60, 21, 41, 61])
    const avg = decodePng(png(2, 2, 2, [[0, 10, 20, 30, 11, 21, 31], [3, 5, 10, 15, 0, 0, 0]]))
    expect(avg.data[6]).toBe(10) // 5 + ⌊(0 + 10) / 2⌋
    const paeth = decodePng(png(1, 2, 2, [[0, 9, 9, 9], [4, 1, 1, 1]]))
    expect([...paeth.data.subarray(3)]).toEqual([10, 10, 10]) // vizinho de cima domina
  })
  it('recusa o que não é PNG', () => {
    expect(() => decodePng(Buffer.from('nada'))).toThrow()
  })
})

describe('buildImagePdf', () => {
  const img = { width: 2, height: 2, data: Buffer.alloc(12, 200) }
  const pdf = buildImagePdf([img, img, img], 405, 720)
  const text = pdf.toString('latin1')

  it('tem cabeçalho, uma página por imagem e tamanho 405x720', () => {
    expect(text.startsWith('%PDF-1.4')).toBe(true)
    expect(text).toContain('/Count 3')
    expect((text.match(/\/Type \/Page /g) ?? []).length).toBe(3)
    expect(text).toContain('/MediaBox [0 0 405 720]')
    expect(text.trimEnd().endsWith('%%EOF')).toBe(true)
  })
  it('o filtro Up é desfeito pelo decodificador de PNG (mesmo formato que o PDF usa)', () => {
    const data = Buffer.from([10, 20, 30, 11, 21, 31, 20, 40, 60, 21, 41, 61])
    const roundTrip = decodePng(png(2, 2, 2, [[2, 10, 20, 30, 11, 21, 31], [2, 10, 20, 30, 10, 20, 30]]))
    expect(roundTrip.data.equals(data)).toBe(true)
    expect(text).toContain('/Predictor 15 /Colors 3 /BitsPerComponent 8 /Columns 2')
  })
  it('a tabela xref aponta para o início de cada objeto', () => {
    const start = Number(/startxref\n(\d+)/.exec(text)![1])
    expect(text.slice(start, start + 4)).toBe('xref')
    const entries = [...text.slice(start).matchAll(/^(\d{10}) 00000 n $/gm)]
    expect(entries.length).toBeGreaterThan(6)
    entries.forEach((m, i) => expect(text.startsWith(`${i + 1} 0 obj\n`, Number(m[1]))).toBe(true))
  })
})
