'use client'

import { useEffect } from 'react'
import { useQueryClient } from '@tanstack/react-query'

// O cache do TanStack Query fica no layout raiz e sobrevive à navegação: ao trocar de perfil, apaga tudo, para a tela
// de um perfil nunca mostrar (nem editar) dados de outro.
let lastProfile: string | null = null

export function ProfileQueryReset({ perfil }: { perfil: string }) {
  const queryClient = useQueryClient()
  useEffect(() => {
    if (lastProfile !== null && lastProfile !== perfil) queryClient.clear()
    lastProfile = perfil
  }, [perfil, queryClient])
  return null
}
