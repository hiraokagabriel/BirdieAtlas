import type { Metadata } from 'next'
import { AthleteNotFound } from '@/components/public/athlete-not-found'

export const metadata: Metadata = { title: 'Atleta não encontrado · BirdieAtlas' }

export default function AthleteNotFoundPage() {
  return <AthleteNotFound />
}
