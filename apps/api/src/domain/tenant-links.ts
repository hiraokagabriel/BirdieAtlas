// Vínculos pai ↔ filho entre perfis (Fase C; ver especificação, Tenant). O grafo pode ter um perfil pai e filho ao
// mesmo tempo e um filho com vários pais, mas nunca ciclo: senão um perfil leria a si mesmo pelos filhos.

export interface TenantLinkEdge {
  parentTenantId: string
  childTenantId: string
}

/** Propor parent → child fecha ciclo se parent já é alcançável descendo a partir de child (ou se são o mesmo). */
export function wouldCreateCycle(links: readonly TenantLinkEdge[], parentTenantId: string, childTenantId: string): boolean {
  if (parentTenantId === childTenantId) return true
  const children = new Map<string, string[]>()
  for (const { parentTenantId: p, childTenantId: c } of links) children.set(p, [...(children.get(p) ?? []), c])
  const visited = new Set<string>()
  const stack = [childTenantId]
  while (stack.length > 0) {
    const current = stack.pop()!
    if (current === parentTenantId) return true
    if (visited.has(current)) continue
    visited.add(current)
    stack.push(...(children.get(current) ?? []))
  }
  return false
}
