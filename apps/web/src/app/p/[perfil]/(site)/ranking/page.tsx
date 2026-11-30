import type { Metadata } from 'next'
import { RankingView } from '@/components/public/ranking-view'
import { shareImagePath } from '@/lib/share'
import { loadRankingShare } from '@/lib/share-data'
import { profilePath } from '@/lib/profile'
import { shareMetadata } from '@/lib/share-metadata'

// A classificação muda a cada torneio encerrado; renderiza por requisição.
export const dynamic = 'force-dynamic'

type PageProps = { params: Promise<{ perfil: string }>; searchParams: Promise<{ ranking?: string | string[] }> }

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { perfil } = await params
  const load = await loadRankingShare(perfil, null)
  if (load.status !== 'ok') return { title: 'Ranking · BirdieAtlas' }
  return shareMetadata({
    title: load.title,
    description: load.description,
    path: profilePath(perfil, '/ranking'),
    imagePath: shareImagePath(profilePath(perfil, '/ranking')),
    imageAlt: `Top 10 do ranking ${load.card.title}`,
  })
}

export default async function PublicRankingPage({ params, searchParams }: PageProps) {
  const { perfil } = await params
  const { ranking } = await searchParams
  const rankingId = typeof ranking === 'string' ? ranking : null
  const load = await loadRankingShare(perfil, rankingId)
  const share =
    load.status === 'ok'
      ? { title: load.title, text: load.description }
      : { title: 'Ranking · BirdieAtlas', text: 'Classificação atualizada no BirdieAtlas.' }
  return <RankingView tenantSlug={perfil} share={share} {...(rankingId ? { initialRankingId: rankingId } : {})} />
}
