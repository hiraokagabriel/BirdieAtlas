import { randomUUID } from 'crypto'
import type { FastifyInstance } from 'fastify'
import { eq } from 'drizzle-orm'
import { z } from 'zod'
import { IMAGE_MAX_BYTES, IMAGE_MIME_TYPES } from '@birdie-atlas/validators'
import { db } from '../db/index.js'
import { images } from '../db/schema.js'
import { requestTenantId } from '../middleware/tenant-scope.js'

// Logos enviados pelo admin. O navegador já recorta e comprime (WebP); aqui só se valida e se guarda.
// Escrita só no modo admin (guard global); leitura pública, por id imprevisível, com cache longo.

const uploadSchema = z.object({
  mime: z.enum(IMAGE_MIME_TYPES),
  /** Arquivo em base64 (sem prefixo `data:`). */
  data: z.string().min(1),
  width: z.number().int().min(1).max(4096),
  height: z.number().int().min(1).max(4096),
})

/** Confere o início do arquivo: o `mime` informado não basta. */
export function matchesMime(bytes: Buffer, mime: (typeof IMAGE_MIME_TYPES)[number]): boolean {
  if (mime === 'image/png') return bytes.length > 8 && bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  if (mime === 'image/jpeg') return bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff
  return bytes.length > 12 && bytes.subarray(0, 4).toString('ascii') === 'RIFF' && bytes.subarray(8, 12).toString('ascii') === 'WEBP'
}

export async function imagesRoutes(app: FastifyInstance) {
  // base64 de 512 KB ocupa cerca de 700 KB: cabe no limite padrão do corpo (1 MB).
  app.post('/images', async (request, reply) => {
    const body = uploadSchema.parse(request.body)
    const bytes = Buffer.from(body.data, 'base64')
    if (bytes.length === 0 || bytes.length > IMAGE_MAX_BYTES) {
      return reply.status(413).send({ error: `A imagem deve ter até ${IMAGE_MAX_BYTES / 1024} KB depois de comprimida.`, code: 'IMAGE_TOO_LARGE' })
    }
    if (!matchesMime(bytes, body.mime)) {
      return reply.status(422).send({ error: 'O arquivo não é uma imagem válida do formato informado.', code: 'INVALID_IMAGE' })
    }
    const id = randomUUID()
    await db.insert(images).values({ id, tenantId: requestTenantId(request), mime: body.mime, bytes, width: body.width, height: body.height })
    return reply.status(201).send({ id, width: body.width, height: body.height, size: bytes.length })
  })

  app.get('/images/:imageId', async (request, reply) => {
    const { imageId } = z.object({ imageId: z.string().min(1).max(64) }).parse(request.params)
    const [row] = await db.select().from(images).where(eq(images.id, imageId))
    if (!row) return reply.status(404).send({ error: 'Image not found' })
    return reply
      .header('Content-Type', row.mime)
      .header('Cache-Control', 'public, max-age=31536000, immutable')
      .header('X-Content-Type-Options', 'nosniff')
      .header('Cross-Origin-Resource-Policy', 'cross-origin')
      .send(row.bytes)
  })
}
