import { describe, expect, it } from 'vitest'
import { requiresAdmin } from './admin-guard.js'

describe('requiresAdmin', () => {
  it('protects every write', () => {
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
      expect(requiresAdmin(method, '/tournaments/:id')).toBe(true)
    }
  })

  it('leaves public reads open', () => {
    expect(requiresAdmin('GET', '/tournaments')).toBe(false)
    expect(requiresAdmin('GET', '/athletes/:id/profile')).toBe(false)
    expect(requiresAdmin('OPTIONS', '/athletes')).toBe(false)
    expect(requiresAdmin('GET', '/tenants/by-slug/:slug')).toBe(false)
  })

  it('protects the profile writes, the master PIN change included', () => {
    expect(requiresAdmin('POST', '/tenants')).toBe(true)
    expect(requiresAdmin('PUT', '/tenants/:id/pin')).toBe(true)
    expect(requiresAdmin('POST', '/admin/master-session')).toBe(false)
  })

  it('protects reads with personal data', () => {
    expect(requiresAdmin('GET', '/athletes')).toBe(true)
    expect(requiresAdmin('GET', '/athletes/:id')).toBe(true)
    expect(requiresAdmin('GET', '/athletes/export.csv')).toBe(true)
    expect(requiresAdmin('GET', '/tournaments/:id/results/export.csv')).toBe(false)
    expect(requiresAdmin('GET', '/tournaments/:id/standings/export.csv')).toBe(false)
    expect(requiresAdmin('GET', '/tournaments/:id/schedule/export.csv')).toBe(false)
    expect(requiresAdmin('GET', '/clubs/:id/athletes/export.csv')).toBe(true)
    expect(requiresAdmin('GET', '/dashboard/attention')).toBe(true)
    expect(requiresAdmin('GET', '/dashboard/stats')).toBe(false)
    expect(requiresAdmin('GET', '/registrations/tournament/:tournamentId')).toBe(true)
    expect(requiresAdmin('GET', '/draws/matches/:matchId/result-history')).toBe(true)
    expect(requiresAdmin('GET', '/tenant-links')).toBe(true)
    expect(requiresAdmin('GET', '/tournaments/categories/:categoryId/registrations')).toBe(false)
    expect(requiresAdmin('GET', '/tournaments/:id/qualifier-slots')).toBe(true)
  })

  it('protects the registrations CSV export but leaves the public ranking CSV open', () => {
    expect(requiresAdmin('GET', '/tournaments/:id/registrations/export.csv')).toBe(true)
    expect(requiresAdmin('HEAD', '/tournaments/:id/registrations/export.csv')).toBe(true)
    expect(requiresAdmin('GET', '/rankings/:rankingId/entries/export.csv')).toBe(false)
  })

  it('never guards the admin-mode toggle or unmatched routes', () => {
    expect(requiresAdmin('PATCH', '/dev/admin-mode')).toBe(false)
    expect(requiresAdmin('POST', undefined)).toBe(false)
  })
})
