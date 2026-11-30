// Identidade da pessoa no ranking do perfil pai (Fase C2; ver especificação, Pontos e ranking). A mesma pessoa em
// perfis diferentes tem o mesmo código público: o ranking soma pelo código e aponta para um atleta canônico.

/** Chave da pessoa (simples) ou da dupla (códigos em ordem crescente). */
export function personKey(codes: readonly number[]): string {
  return [...codes].sort((a, b) => a - b).join('::')
}

export interface CanonicalCandidate {
  id: string
  tenantId: string
  importedFromAthleteId: string | null
  deletedAt: Date | null
}

/** Não excluído, depois do perfil do ranking, depois original, depois menor id. */
export function pickCanonicalAthlete(candidates: readonly CanonicalCandidate[], rankingTenantId: string): string | undefined {
  const rank = (c: CanonicalCandidate) => [
    c.deletedAt === null ? 0 : 1,
    c.tenantId === rankingTenantId ? 0 : 1,
    c.importedFromAthleteId === null ? 0 : 1,
  ]
  return [...candidates].sort((a, b) => {
    const ra = rank(a)
    const rb = rank(b)
    for (let i = 0; i < ra.length; i++) if (ra[i] !== rb[i]) return ra[i]! - rb[i]!
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
  })[0]?.id
}
