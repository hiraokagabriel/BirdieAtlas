import type { Metadata } from 'next'
import { TournamentView } from '@/components/public/tournament-view'
import type { PublicSummary } from '@/lib/public-summary'
import { shareImagePath } from '@/lib/share'
import { loadPublicSummary, loadTournamentShare } from '@/lib/share-data'
import { profilePath } from '@/lib/profile'
import { shareMetadata } from '@/lib/share-metadata'

// O resultado muda a cada partida e a cada encerramento; renderiza por requisição.
export const dynamic = 'force-dynamic'

type PageProps = { params: Promise<{ perfil: string; slug: string }>; searchParams: Promise<{ categoria?: string | string[]; aba?: string | string[] }> }

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { perfil, slug } = await params
  const load = await loadTournamentShare(perfil, slug)
  if (load.status !== 'ok') return { title: 'Torneio · BirdieAtlas' }
  return shareMetadata({
    title: load.title,
    description: load.description,
    path: profilePath(perfil, `/t/${slug}`),
    imagePath: shareImagePath(profilePath(perfil, `/t/${slug}`)),
    imageAlt: `Cartão de ${load.card.name}`,
  })
}

export default async function PublicTournamentPage({ params, searchParams }: PageProps) {
  const { perfil, slug } = await params
  // `?categoria=<id>` abre direto o chaveamento dessa categoria (link "Se vencer → Final" da página do jogador).
  // `?aba=agenda` ou `?aba=inscritos` abre direto nessa aba (link do horário na linha de partida).
  const { categoria, aba } = await searchParams
  // Sem `aba` nem `categoria`, abre na Visão geral; `categoria` abre o chaveamento dela.
  const initialTab = aba === 'agenda' ? 'schedule' : aba === 'inscritos' ? 'registrations' : aba === 'chaves' || categoria ? 'bracket' : 'overview'
  const load = await loadTournamentShare(perfil, slug)
  // Sem dados (API fora do ar ou torneio inexistente) a view cuida do próprio estado de erro/404;
  // o texto de compartilhamento só perde o resumo.
  const share =
    load.status === 'ok'
      ? { title: load.title, text: load.description }
      : { title: 'Torneio · BirdieAtlas', text: 'Chave e resultados no BirdieAtlas.' }
  // Resumo pronto do servidor: a tela abre sem as duas chamadas em fila no navegador. Falhou (rascunho, oculto, API fora do ar):
  // a tela busca sozinha, com o token de admin se houver.
  const initialSummary: PublicSummary | undefined = await loadPublicSummary(perfil, slug).then((s) => s ?? undefined, () => undefined)
  return <TournamentView slug={slug} share={share} {...(initialSummary ? { initialSummary } : {})} initialCategoryId={typeof categoria === 'string' ? categoria : undefined} initialTab={initialTab} />
}
