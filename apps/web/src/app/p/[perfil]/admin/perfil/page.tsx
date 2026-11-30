import type { Metadata } from 'next'
import { TenantLinksPanel } from '@/components/profile/tenant-links-panel'

export const metadata: Metadata = { title: 'Perfil · Administração · BirdieAtlas' }

export default function ProfilePage() {
  return <TenantLinksPanel />
}
