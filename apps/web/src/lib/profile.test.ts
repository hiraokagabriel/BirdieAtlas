import { describe, expect, it } from 'vitest'
import { profilePath, slugFromPathname } from './profile'

describe('profile', () => {
  it('profilePath prefixa o perfil', () => {
    expect(profilePath('fpb-sp')).toBe('/p/fpb-sp')
    expect(profilePath('fpb-sp', '/ranking')).toBe('/p/fpb-sp/ranking')
  })

  it('slugFromPathname lê o slug da URL', () => {
    expect(slugFromPathname('/p/fpb-sp')).toBe('fpb-sp')
    expect(slugFromPathname('/p/fpb-sp/admin/athletes')).toBe('fpb-sp')
    expect(slugFromPathname('/admin')).toBeNull()
    expect(slugFromPathname('/')).toBeNull()
    expect(slugFromPathname('/px/a')).toBeNull()
  })
})
