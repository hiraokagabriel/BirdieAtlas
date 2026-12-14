import { parseShareFormat } from '@/lib/share'
import { loadTournamentShare } from '@/lib/share-data'
import { PODIUMS_LAYOUT, podiumsImageHeight } from '@/lib/share-cards'
import { shareTheme } from '@/lib/branding'
import { PodiumsCard, TournamentCard } from '@/lib/share-image/cards'
import { loadShareLogo } from '@/lib/share-image/logo'
import { renderShareImage } from '@/lib/share-image/respond'

// Imagem de compartilhamento do torneio: 1200x630 (padrão), `?format=portrait` (1080x1350, pódio) ou
// `?format=podiums` (1080 de largura e altura conforme as categorias, com todos os pódios; sem pódio, sai a
// versão portrait). `?download=1` devolve o PNG como anexo.
export async function GET(request: Request, { params }: { params: Promise<{ perfil: string; slug: string }> }) {
  const { perfil, slug } = await params
  const query = new URL(request.url).searchParams
  const requested = query.get('format')
  const format = requested === 'podiums' ? 'portrait' : parseShareFormat(requested)
  const load = await loadTournamentShare(perfil, slug)
  const podiums = requested === 'podiums' && load.status === 'ok' && load.card.podium.length > 0 ? load.card.podium : null
  // Identidade do torneio: cor do tema claro e logo no lugar da marca, em todos os formatos.
  const theme = load.status === 'ok' ? shareTheme(load.card.branding) : null
  const logo = load.status === 'ok' ? await loadShareLogo(load.card.branding?.logoImageId) : null
  return renderShareImage({
    load,
    format,
    size: podiums ? { width: PODIUMS_LAYOUT.width, height: podiumsImageHeight(podiums) } : undefined,
    render: (card, host) => (podiums ? <PodiumsCard model={card} host={host} theme={theme} logo={logo} /> : <TournamentCard model={card} format={format} host={host} theme={theme} logo={logo} />),
    notFoundHeadline: 'Torneio não encontrado',
    download: query.has('download')
      ? {
          name: load.status === 'ok' ? load.card.name : slug,
          suffix: podiums ? 'podios' : format === 'portrait' ? 'story' : undefined,
        }
      : null,
  })
}
