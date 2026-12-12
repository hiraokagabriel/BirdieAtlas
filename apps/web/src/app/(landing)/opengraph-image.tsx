import { ImageResponse } from 'next/og'
import { SHARE_IMAGE_SIZES, getSiteUrl } from '@/lib/share'
import { FallbackCard } from '@/lib/share-image/cards'
import { loadBrandFonts } from '@/lib/share-image/fonts'

// Imagem Open Graph da raiz (docs/PLANO_LANDING.md, 3.1): mesma identidade das imagens de compartilhamento, sem dados reais.
export const alt = 'BirdieAtlas: badminton do sorteio ao pódio'
export const size = SHARE_IMAGE_SIZES.landscape
export const contentType = 'image/png'

export default async function Image() {
  const fonts = await loadBrandFonts()
  return new ImageResponse(
    <FallbackCard headline="Badminton do sorteio ao pódio" format="landscape" host={new URL(getSiteUrl()).host} />,
    { ...size, ...(fonts.length > 0 ? { fonts } : {}) },
  )
}
