import { unstable_rethrow } from 'next/navigation'
import { checkContract } from './contract'
import type { ApiErrorBody } from '@birdie-atlas/types'
import { adminAuthHeaders } from '@/lib/admin-token'
export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001'

/** Segundos que o SSR reaproveita leituras públicas (alinhado ao cache de 20 s da API); placar ao vivo nunca usa. */
export const PUBLIC_REVALIDATE_S = Number(process.env['PUBLIC_REVALIDATE_S'] ?? 20)

type ApiFetchOptions = Omit<RequestInit, 'body'> & {
  /** Automatically serializes the value as JSON and sets Content-Type header. */
  json?: unknown
  /** Slug do perfil (`X-Tenant`); sem ele, usa o perfil da URL atual no navegador. */
  tenant?: string
  /** Só no servidor, em leituras públicas: reaproveita a resposta por N segundos no cache de dados do Next (padrão: sem cache). */
  revalidate?: number
}

/** Erro lançado por `apiFetch`, já interpretado a partir do contrato `{ error, code, details }`. */
export class ApiError extends Error {
  readonly status: number
  readonly code: string | undefined
  readonly details: unknown

  constructor(status: number, message: string, code?: string, details?: unknown) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
    this.details = details
  }
}

function isApiErrorBody(value: unknown): value is ApiErrorBody {
  return typeof value === 'object' && value !== null && typeof (value as ApiErrorBody).error === 'string'
}

async function toApiError(res: Response): Promise<ApiError> {
  const text = await res.text().catch(() => '')
  let body: unknown = undefined
  try {
    body = text ? JSON.parse(text) : undefined
  } catch {
    // Corpo não-JSON (ex.: proxy ou HTML de erro): usa o texto cru como mensagem.
  }

  if (isApiErrorBody(body)) {
    return new ApiError(res.status, body.error, body.code, body.details)
  }

  return new ApiError(res.status, text || `Erro ${res.status} na API.`)
}

export async function apiFetch<T>(path: string, options?: ApiFetchOptions): Promise<T> {
  const { json, headers, tenant, revalidate, ...rest } = options ?? {}

  // Cabeçalhos do chamador vencem; o token de admin (modo PIN) só entra no navegador.
  const merged = new Headers(headers)
  if (json !== undefined && !merged.has('Content-Type')) merged.set('Content-Type', 'application/json')
  if (tenant && !merged.has('X-Tenant')) merged.set('X-Tenant', tenant)
  for (const [name, value] of Object.entries(adminAuthHeaders())) if (!merged.has(name)) merged.set(name, value)

  const res = await fetch(`${API_URL}${path}`, {
    ...(revalidate === undefined ? { cache: 'no-store' as const } : { next: { revalidate } }),
    ...rest,
    ...(json !== undefined && { body: JSON.stringify(json) }),
    headers: merged,
  }).catch((err: unknown) => {
    // Sinais internos do Next (ex.: renderização dinâmica) precisam continuar subindo.
    unstable_rethrow(err)
    throw new ApiError(
      0,
      `Não foi possível conectar à API (${path}): ${err instanceof Error ? err.message : String(err)}`,
      'NETWORK_ERROR',
    )
  })

  checkContract(res.headers)

  if (!res.ok) {
    throw await toApiError(res)
  }

  if (res.status === 204) {
    return undefined as T
  }

  return res.json() as Promise<T>
}
