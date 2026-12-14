import { deflateSync, inflateSync } from 'node:zlib'

// PDF só com imagens, uma por página, sem dependência: decodifica o PNG do Satori (8 bits, RGB ou RGBA, sem entrelaçamento),
// descarta o alfa sobre fundo branco e grava os pixels com Flate. Só roda no servidor (usa `node:zlib`).

export type RgbImage = { width: number; height: number; data: Buffer }

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

/** Defiltra as linhas do PNG (filtros 0 a 4) para pixels crus de `bpp` bytes. */
function unfilter(raw: Buffer, width: number, height: number, bpp: number): Buffer {
  const stride = width * bpp
  const out = Buffer.alloc(stride * height)
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)]!
    const src = y * (stride + 1) + 1
    const row = y * stride
    for (let x = 0; x < stride; x++) {
      const left = x >= bpp ? out[row + x - bpp]! : 0
      const up = y > 0 ? out[row - stride + x]! : 0
      const upLeft = y > 0 && x >= bpp ? out[row - stride + x - bpp]! : 0
      let add = 0
      if (filter === 1) add = left
      else if (filter === 2) add = up
      else if (filter === 3) add = (left + up) >> 1
      else if (filter === 4) {
        const p = left + up - upLeft
        const pa = Math.abs(p - left)
        const pb = Math.abs(p - up)
        const pc = Math.abs(p - upLeft)
        add = pa <= pb && pa <= pc ? left : pb <= pc ? up : upLeft
      } else if (filter !== 0) throw new Error(`Filtro de PNG desconhecido: ${filter}`)
      out[row + x] = (raw[src + x]! + add) & 255
    }
  }
  return out
}

export function decodePng(png: Buffer): RgbImage {
  if (png.length < 33 || !png.subarray(0, 8).equals(PNG_SIGNATURE)) throw new Error('Não é um PNG.')
  let width = 0
  let height = 0
  let colorType = 0
  const idat: Buffer[] = []
  for (let pos = 8; pos + 8 <= png.length; ) {
    const length = png.readUInt32BE(pos)
    const type = png.toString('ascii', pos + 4, pos + 8)
    const body = png.subarray(pos + 8, pos + 8 + length)
    if (type === 'IHDR') {
      width = body.readUInt32BE(0)
      height = body.readUInt32BE(4)
      colorType = body[9]!
      if (body[8] !== 8 || body[12] !== 0) throw new Error('PNG com 16 bits ou entrelaçado não é suportado.')
    } else if (type === 'IDAT') idat.push(body)
    else if (type === 'IEND') break
    pos += 12 + length
  }
  if (colorType !== 2 && colorType !== 6) throw new Error(`Tipo de cor de PNG não suportado: ${colorType}.`)
  const bpp = colorType === 6 ? 4 : 3
  const pixels = unfilter(inflateSync(Buffer.concat(idat)), width, height, bpp)
  if (bpp === 3) return { width, height, data: pixels }
  const rgb = Buffer.alloc(width * height * 3)
  for (let i = 0, o = 0; i < pixels.length; i += 4, o += 3) {
    const a = pixels[i + 3]! / 255
    for (let c = 0; c < 3; c++) rgb[o + c] = Math.round(pixels[i + c]! * a + 255 * (1 - a))
  }
  return { width, height, data: rgb }
}

/** Aplica o filtro Up do PNG (cada linha menos a de cima, com o byte de filtro na frente): o gradiente de fundo vira quase só zeros. */
function filterUp(image: RgbImage): Buffer {
  const stride = image.width * 3
  const out = Buffer.alloc((stride + 1) * image.height)
  for (let y = 0; y < image.height; y++) {
    const row = y * (stride + 1)
    out[row] = 2
    for (let x = 0; x < stride; x++) out[row + 1 + x] = (image.data[y * stride + x]! - (y > 0 ? image.data[(y - 1) * stride + x]! : 0)) & 255
  }
  return out
}

/**
 * PDF com uma imagem por página. A página mede `pageWidth` x `pageHeight` pontos e a imagem a preenche
 * (as imagens já têm a proporção da página).
 */
export function buildImagePdf(images: readonly RgbImage[], pageWidth: number, pageHeight: number): Buffer {
  const objects: Buffer[] = []
  const add = (body: string | Buffer): number => {
    objects.push(Buffer.isBuffer(body) ? body : Buffer.from(body, 'latin1'))
    return objects.length
  }
  const stream = (dict: string, data: Buffer) => Buffer.concat([Buffer.from(`<< ${dict} /Length ${data.length} >>\nstream\n`, 'latin1'), data, Buffer.from('\nendstream', 'latin1')])

  // Objetos 1 e 2 (catálogo e árvore de páginas) são reservados: os números das páginas dependem da ordem.
  add('')
  add('')
  const pageIds: number[] = []
  images.forEach((image, i) => {
    const imageId = add(stream(`/Type /XObject /Subtype /Image /Width ${image.width} /Height ${image.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode /DecodeParms << /Predictor 15 /Colors 3 /BitsPerComponent 8 /Columns ${image.width} >>`, deflateSync(filterUp(image))))
    const content = Buffer.from(`q ${pageWidth} 0 0 ${pageHeight} 0 0 cm /Im${i} Do Q`, 'latin1')
    const contentId = add(stream('', content))
    pageIds.push(add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageWidth} ${pageHeight}] /Resources << /XObject << /Im${i} ${imageId} 0 R >> >> /Contents ${contentId} 0 R >>`))
  })
  objects[0] = Buffer.from('<< /Type /Catalog /Pages 2 0 R >>', 'latin1')
  objects[1] = Buffer.from(`<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`, 'latin1')

  const parts: Buffer[] = [Buffer.from('%PDF-1.4\n', 'latin1')]
  const offsets: number[] = []
  let size = parts[0]!.length
  objects.forEach((body, i) => {
    offsets.push(size)
    const part = Buffer.concat([Buffer.from(`${i + 1} 0 obj\n`, 'latin1'), body, Buffer.from('\nendobj\n', 'latin1')])
    parts.push(part)
    size += part.length
  })
  const xref = [`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`, ...offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`)].join('')
  parts.push(Buffer.from(`${xref}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${size}\n%%EOF\n`, 'latin1'))
  return Buffer.concat(parts)
}
