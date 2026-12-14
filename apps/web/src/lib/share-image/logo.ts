import { API_URL } from '@/lib/api'

/**
 * Logo do torneio como data URL para o Satori (que busca a imagem sem limite de tempo). Só PNG e JPEG: o Satori não lê WebP,
 * e um arquivo que ele recusa derrubaria a imagem inteira. Qualquer falha devolve `null` e a imagem sai sem logo.
 */
export async function loadShareLogo(imageId: string | null | undefined): Promise<string | null> {
  if (!imageId) return null
  try {
    const res = await fetch(`${API_URL}/images/${encodeURIComponent(imageId)}`, { signal: AbortSignal.timeout(4000) })
    const mime = res.headers.get('content-type')
    if (!res.ok || (mime !== 'image/png' && mime !== 'image/jpeg')) return null
    return `data:${mime};base64,${Buffer.from(await res.arrayBuffer()).toString('base64')}`
  } catch {
    return null
  }
}
