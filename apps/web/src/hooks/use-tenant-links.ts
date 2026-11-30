'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { apiFetch } from '@/lib/api'
import { useProfileSlug } from '@/lib/use-profile-slug'

export interface LinkTenant {
  id: string
  name: string
  slug: string
  type: string
}

export interface TenantLink {
  id: string
  status: 'pending' | 'accepted'
  createdAt: string
  acceptedAt: string | null
  parent: LinkTenant
  child: LinkTenant
}

export function useTenantLinks() {
  const perfil = useProfileSlug()
  return useQuery({
    queryKey: ['tenant-links', perfil],
    queryFn: async () => (await apiFetch<{ data: TenantLink[] }>('/tenant-links?pageSize=100')).data,
  })
}

// shortcut: 100 perfis no máximo na escolha; paginar quando houver mais.
export function useTenantOptions() {
  return useQuery({
    queryKey: ['tenants', 'options'],
    queryFn: async () => (await apiFetch<{ data: LinkTenant[] }>('/tenants?pageSize=100')).data,
  })
}

/** Propor, aceitar e revogar (cancelar/recusar) vínculos; todas invalidam a lista. */
export function useTenantLinkActions() {
  const queryClient = useQueryClient()
  const perfil = useProfileSlug()
  const onSuccess = () => queryClient.invalidateQueries({ queryKey: ['tenant-links', perfil] })
  return {
    propose: useMutation({
      mutationFn: (childTenantId: string) => apiFetch('/tenant-links', { method: 'POST', json: { childTenantId } }),
      onSuccess,
    }),
    accept: useMutation({
      mutationFn: (id: string) => apiFetch(`/tenant-links/${id}/accept`, { method: 'POST' }),
      onSuccess,
    }),
    revoke: useMutation({
      mutationFn: (id: string) => apiFetch(`/tenant-links/${id}`, { method: 'DELETE' }),
      onSuccess,
    }),
  }
}
