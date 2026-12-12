/**
 * Memo em memória de leituras pesadas e compartilhadas (ex.: o torneio inteiro na página do jogador), para o banco
 * (Supabase Free, 5 GB de saída por ciclo) ser consultado uma vez por chave a cada TTL, não a cada visitante.
 * Diferente do cache HTTP (`read-cache.ts`), guarda o dado e não a resposta: o que muda por requisição (placar ao
 * vivo) continua sendo lido na hora. Qualquer escrita HTTP esvazia tudo (`bumpWriteEpoch`, chamado pelo read-cache).
 * Vale com uma instância só da API, como o read-cache.
 */
export const MEMO_TTL_MS = 20_000
const MAX_ENTRIES = 200

let epoch = 0
export const bumpWriteEpoch = () => void epoch++

const entries = new Map<string, { value: Promise<unknown>; expires: number; epoch: number }>()

export function memoRead<T>(key: string, load: () => Promise<T>, ttlMs = MEMO_TTL_MS): Promise<T> {
  const hit = entries.get(key)
  if (hit && hit.epoch === epoch && hit.expires > Date.now()) return hit.value as Promise<T>
  const value = load()
  // A época é a de antes da leitura: se uma escrita ocorrer no meio, a próxima chamada já consulta de novo.
  entries.set(key, { value, expires: Date.now() + ttlMs, epoch })
  value.catch(() => {
    if (entries.get(key)?.value === value) entries.delete(key)
  })
  if (entries.size > MAX_ENTRIES) entries.delete(entries.keys().next().value as string)
  return value
}
