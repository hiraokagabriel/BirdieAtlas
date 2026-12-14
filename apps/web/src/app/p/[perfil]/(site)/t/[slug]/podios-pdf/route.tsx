import { ImageResponse } from 'next/og'
import { API_URL } from '@/lib/api'
import { shareTheme } from '@/lib/branding'
import { buildImagePdf, decodePng } from '@/lib/pdf-images'
import { PODIUM_PAGE, podiumPages } from '@/lib/share-cards'
import { getSiteUrl, shareImageFilename } from '@/lib/share'
import { loadTournamentShare } from '@/lib/share-data'
import { PodiumsCard } from '@/lib/share-image/cards'
import { loadBrandFonts } from '@/lib/share-image/fonts'

// PDF com os pódios do torneio em páginas 9:16 (1080 x 1920 px, 405 x 720 pt), o tamanho de uma tela de celular em pé.
// Cada página é a mesma imagem de `share-image?format=podiums`, repartida sem cortar categoria. `?download=1` baixa o arquivo.
export const runtime = 'nodejs'

const CACHE_OK = 'public, max-age=60, s-maxage=300, stale-while-revalidate=600'
const SIZE = { width: PODIUM_PAGE.width, height: PODIUM_PAGE.height }

/** Logo do torneio como data URL (o Satori busca a imagem sozinho, mas sem limite de tempo). Qualquer falha devolve `null` e a página sai sem logo. */
async function loadLogo(imageId: string | null | undefined): Promise<string | null> {
  if (!imageId) return null
  try {
    const res = await fetch(`${API_URL}/images/${encodeURIComponent(imageId)}`, { signal: AbortSignal.timeout(4000) })
    const mime = res.headers.get('content-type')
    if (!res.ok || !mime?.startsWith('image/')) return null
    return `data:${mime};base64,${Buffer.from(await res.arrayBuffer()).toString('base64')}`
  } catch {
    return null
  }
}

export async function GET(request: Request, { params }: { params: Promise<{ perfil: string; slug: string }> }) {
  const { perfil, slug } = await params
  const load = await loadTournamentShare(perfil, slug)
  if (load.status === 'not_found') return new Response('Torneio não encontrado.', { status: 404, headers: { 'Cache-Control': 'public, max-age=60' } })
  if (load.status !== 'ok') return new Response('Não foi possível carregar o torneio. Tente de novo.', { status: 503, headers: { 'Cache-Control': 'no-store' } })
  if (load.card.podium.length === 0) return new Response('Este torneio ainda não tem pódios.', { status: 404, headers: { 'Cache-Control': 'public, max-age=60' } })

  const host = new URL(getSiteUrl()).host
  const pages = podiumPages(load.card.podium)
  const fonts = await loadBrandFonts()
  const theme = shareTheme(load.card.branding)
  const logo = await loadLogo(load.card.branding?.logoImageId)
  const renderPages = async (withLogo: string | null) => {
    const images = []
    for (const page of pages) {
      const element = <PodiumsCard model={load.card} host={host} page={page} theme={theme} logo={withLogo} />
      const png = await new ImageResponse(element, { ...SIZE, ...(fonts.length > 0 ? { fonts } : {}) }).arrayBuffer()
      images.push(decodePng(Buffer.from(png)))
    }
    return images
  }
  try {
    // Se o Satori não aceitar o formato do logo, tenta de novo sem ele: o PDF nunca falha por causa do logo.
    const images = await renderPages(logo).catch((err) => {
      if (!logo) throw err
      console.error('[podios-pdf] falha com o logo, gerando sem ele:', err)
      return renderPages(null)
    })
    const pdf = buildImagePdf(images, PODIUM_PAGE.width * 0.375, PODIUM_PAGE.height * 0.375)
    const headers: Record<string, string> = { 'Content-Type': 'application/pdf', 'Cache-Control': CACHE_OK }
    if (new URL(request.url).searchParams.has('download')) {
      headers['Content-Disposition'] = `attachment; filename="${shareImageFilename(load.card.name, 'podios').replace(/\.png$/, '.pdf')}"`
    }
    return new Response(new Uint8Array(pdf), { headers })
  } catch (err) {
    console.error('[podios-pdf] falha ao gerar o PDF:', err)
    return new Response('Não foi possível gerar o PDF.', { status: 503, headers: { 'Cache-Control': 'no-store' } })
  }
}
