import type { ReactNode } from 'react'
import type { TournamentBranding } from '@birdie-atlas/validators'
import { brandCss } from '@/lib/branding'

/**
 * Aplica a identidade visual do campeonato aos filhos: as variáveis de cor mudam só aqui dentro, nos dois temas.
 * Sem identidade, não muda nada. O wrapper não gera caixa (`contents`).
 */
export function BrandScope({ id, branding, children }: { id: string; branding: TournamentBranding | null | undefined; children: ReactNode }) {
  if (!branding) return <>{children}</>
  return (
    <>
      <style>{brandCss(id, branding)}</style>
      <div data-brand={id.replace(/[^\w-]/g, '')} className="contents">{children}</div>
    </>
  )
}
