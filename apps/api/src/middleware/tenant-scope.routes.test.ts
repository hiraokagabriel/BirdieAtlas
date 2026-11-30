import Fastify from 'fastify'
import { describe, expect, it } from 'vitest'
import { pathResourceRefs } from '../domain/tenant-scope.js'
import { devAdminModeRoutes, adminSessionRoutes } from './admin-guard.js'
import { athletesRoutes } from '../routes/athletes.js'
import { athleteStatsRoutes } from '../routes/athlete-stats.js'
import { clubsRoutes } from '../routes/clubs.js'
import { tournamentsRoutes } from '../routes/tournaments.js'
import { drawsRoutes } from '../routes/draws.js'
import { scheduleRoutes } from '../routes/schedule.js'
import { courtsRoutes } from '../routes/courts.js'
import { liveRoutes } from '../routes/live.js'
import { rankingsRoutes } from '../routes/rankings.js'
import { dashboardRoutes } from '../routes/dashboard.js'
import { affiliationsRoutes } from '../routes/affiliations.js'
import { tenantsRoutes } from '../routes/tenants.js'
import { tenantLinksRoutes } from '../routes/tenant-links.js'
import { pointRulesRoutes } from '../routes/point-rules.js'
import { pairsRoutes } from '../routes/pairs.js'
import { registrationsRoutes } from '../routes/registrations.js'
import { guestsRoutes } from '../routes/guests.js'
import { playersRoutes } from '../routes/players.js'
import { guestMergeRoutes } from '../routes/guest-merge.js'
import { reportsRoutes } from '../routes/reports.js'
import { importTournamentRoutes } from '../routes/import-tournament.js'

// Todas as rotas reais (mesma ordem de registro do index.ts), sem banco: só o caminho de cada rota é coletado.
// Garante que nenhuma rota nova tenha parâmetro sem dono conhecido em domain/tenant-scope.ts.
async function registeredRouteUrls(): Promise<string[]> {
  const app = Fastify()
  const urls: string[] = []
  app.addHook('onRoute', (route) => {
    urls.push(route.url)
  })
  app.get('/health', async () => ({ ok: true }))
  await app.register(devAdminModeRoutes)
  await app.register(adminSessionRoutes)
  await app.register(athletesRoutes)
  await app.register(athleteStatsRoutes)
  await app.register(clubsRoutes)
  await app.register(tournamentsRoutes)
  await app.register(drawsRoutes)
  await app.register(scheduleRoutes)
  await app.register(courtsRoutes)
  await app.register(liveRoutes)
  await app.register(rankingsRoutes)
  await app.register(dashboardRoutes)
  await app.register(affiliationsRoutes)
  await app.register(tenantsRoutes)
  await app.register(tenantLinksRoutes)
  await app.register(pointRulesRoutes)
  await app.register(pairsRoutes)
  await app.register(registrationsRoutes)
  await app.register(guestsRoutes)
  await app.register(playersRoutes)
  await app.register(guestMergeRoutes)
  await app.register(reportsRoutes)
  await app.register(importTournamentRoutes)
  await app.ready()
  await app.close()
  return urls
}

describe('rotas reais e dono do recurso', () => {
  it('coleta as rotas registradas (inclui as de tournaments e clubs)', async () => {
    const urls = await registeredRouteUrls()
    expect(urls).toContain('/clubs/:id')
    expect(urls).toContain('/tournaments/:id/import')
    expect(urls.length).toBeGreaterThan(50)
  })

  it('pathResourceRefs não lança para nenhuma rota registrada', async () => {
    const urls = await registeredRouteUrls()
    const broken = urls.filter((url) => {
      try {
        pathResourceRefs(url, {})
        return false
      } catch {
        return true
      }
    })
    expect(broken).toEqual([])
  })
})
