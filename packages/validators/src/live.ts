// Fonte única da regra de "partida parada" (docs/PLANO_FEEDBACK_CLIENTE.md, item 1). A web a usa hoje; a API a reaproveita.

/** Partida em andamento sem ponto novo há mais de 2 h é "parada". */
export const LIVE_STALE_MS = 2 * 60 * 60 * 1000;

/** Só as partidas com atualização recente: o atalho "Ao vivo agora" não mostra placar congelado. */
export function freshLiveMatches<M extends { updatedAt: string }>(
  matches: readonly M[],
  now: number = Date.now(),
): M[] {
  return matches.filter((m) => now - Date.parse(m.updatedAt) <= LIVE_STALE_MS);
}
