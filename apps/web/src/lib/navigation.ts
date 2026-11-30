import type { ComponentType, SVGProps } from 'react'
import { Link2, Search } from 'lucide-react'
import { profilePath } from './profile'
import { Building2, Home, LayoutDashboard, Radio, Swords, TrendingUp, Trophy, Users } from '../components/icons/ba'

export interface NavItem {
  label: string
  href: string
  /** Ícone do BA (`@/components/icons/ba`) ou do Lucide: os dois aceitam as props de SVG. */
  icon: ComponentType<SVGProps<SVGSVGElement>>
}

// Fonte única da navegação, por perfil (`/p/[perfil]`). Todo href aqui precisa ter uma rota em src/app
// (garantido por src/lib/navigation.test.ts).
export function adminNav(perfil: string): readonly NavItem[] {
  const items: readonly NavItem[] = [
    { label: 'Dashboard', href: '/admin', icon: LayoutDashboard },
    { label: 'Atletas', href: '/admin/athletes', icon: Users },
    { label: 'Duplas', href: '/admin/pairs', icon: Swords },
    { label: 'Clubes', href: '/admin/clubs', icon: Building2 },
    { label: 'Torneios', href: '/admin/tournaments', icon: Trophy },
    { label: 'Ao vivo', href: '/admin/live', icon: Radio },
    { label: 'Rankings', href: '/admin/rankings', icon: TrendingUp },
    { label: 'Perfil', href: '/admin/perfil', icon: Link2 },
  ]
  return items.map((item) => ({ ...item, href: profilePath(perfil, item.href) }))
}

export function publicNav(perfil: string): readonly NavItem[] {
  return [
    { label: 'Início', href: profilePath(perfil), icon: Home },
    { label: 'Ranking', href: profilePath(perfil, '/ranking'), icon: TrendingUp },
    { label: 'Administração', href: profilePath(perfil, '/admin'), icon: LayoutDashboard },
  ]
}

/**
 * Barra inferior do portal no celular. Aponta para as seções da home do perfil, que é o ponto de partida do
 * portal: ainda não há páginas de lista de torneios, atletas ou clubes (docs/DESIGN.md, Navigation).
 */
export function publicTabNav(perfil: string): readonly NavItem[] {
  return [
    { label: 'Início', href: profilePath(perfil), icon: Home },
    { label: 'Ao vivo', href: profilePath(perfil, '#ao-vivo'), icon: Radio },
    { label: 'Ranking', href: profilePath(perfil, '/ranking'), icon: TrendingUp },
    { label: 'Buscar', href: profilePath(perfil, '#busca'), icon: Search },
  ]
}

/** A raiz de uma seção só fica ativa na própria página; as demais também nas subpáginas. */
export function isNavItemActive(pathname: string, href: string, rootHref: string): boolean {
  if (href === rootHref) return pathname === href
  return pathname === href || pathname.startsWith(`${href}/`)
}
