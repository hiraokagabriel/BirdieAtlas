import { createRequire } from 'node:module'
import path from 'node:path'
import { DATABASE_URL, REPO_ROOT, assertE2eDatabase } from './env.js'

// Imita uma chave de grupos sorteada antes de a eliminatória nascer com o sorteio (#148): apaga as partidas
// da eliminatória direto no banco do E2E. A API não tem como produzir esse estado, só os dados antigos têm.
const apiRequire = createRequire(path.join(REPO_ROOT, 'apps/api/package.json'))

export async function stripKnockout(drawId: string): Promise<void> {
  assertE2eDatabase()
  const { Client } = apiRequire('pg') as {
    Client: new (config: { connectionString: string }) => {
      connect(): Promise<void>
      query(sql: string, params: string[]): Promise<unknown>
      end(): Promise<void>
    }
  }
  const client = new Client({ connectionString: DATABASE_URL })
  await client.connect()
  try {
    await client.query(`delete from matches where draw_id = $1 and stage in ('knockout', 'third_place')`, [drawId])
  } finally {
    await client.end()
  }
}
