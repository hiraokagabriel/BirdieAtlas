'use client'

import { LANDING_CARD_ID } from '@/components/landing/ids'
import { LANDING_OPEN_MEMBER_EVENT } from '@/lib/landing'

/** "Área do organizador" do rodapé: abre o caminho de membros no cartão (docs/PLANO_LANDING.md, 5.3). Sem JavaScript, é só a âncora do cartão. */
export function OrganizerLink() {
  return (
    <a
      href={`#${LANDING_CARD_ID}`}
      onClick={(e) => {
        // Clique modificado ou de outro botão: o navegador segue a âncora.
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return
        // O cartão cancela o evento quando tratou; sem ele (ainda não hidratou), a âncora segue.
        if (!window.dispatchEvent(new Event(LANDING_OPEN_MEMBER_EVENT, { cancelable: true }))) e.preventDefault()
      }}
      className="inline-flex min-h-11 items-center rounded-md px-2 font-semibold transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
    >
      Área do organizador
    </a>
  )
}
