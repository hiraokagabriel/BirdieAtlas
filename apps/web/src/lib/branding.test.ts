import { describe, expect, it } from 'vitest'
import { brandCss, brandTokens, contrast, ensureContrast, mix, primaryProblem, textOn } from './branding'

describe('contrast', () => {
  it('preto sobre branco é 21:1 e cor igual é 1:1', () => {
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21, 0)
    expect(contrast('#336699', '#336699')).toBeCloseTo(1, 5)
  })
})

describe('textOn', () => {
  it('escolhe texto com ao menos 4,5:1 para qualquer cor testada', () => {
    for (const c of ['#2f6f4c', '#ffd400', '#0044cc', '#777777', '#ff0000', '#5bbd88', '#123456']) {
      expect(contrast(c, textOn(c))).toBeGreaterThanOrEqual(4.5)
    }
  })
})

describe('primaryProblem', () => {
  it('aceita azul escuro no tema claro e recusa amarelo', () => {
    expect(primaryProblem('#0044cc', 'light')).toBeNull()
    expect(primaryProblem('#ffd400', 'light')).toMatch(/clara demais/)
  })
  it('aceita branco no tema escuro e recusa azul-marinho', () => {
    expect(primaryProblem('#ffffff', 'dark')).toBeNull()
    expect(primaryProblem('#0a1a4a', 'dark')).toMatch(/escura demais/)
  })
})

describe('ensureContrast', () => {
  it('escurece a cor até passar contra um fundo claro', () => {
    expect(contrast(ensureContrast('#88aa99', '#ffffff', 4.5), '#ffffff')).toBeGreaterThanOrEqual(4.5)
  })
  it('mantém a cor quando já passa', () => {
    expect(ensureContrast('#000000', '#ffffff', 4.5)).toBe('#000000')
  })
})

describe('brandTokens / brandCss', () => {
  it('gera as variáveis e o realce legível nos dois temas', () => {
    for (const [mode, primary] of [['light', '#0044cc'], ['dark', '#9cc0ff']] as const) {
      const t = brandTokens(primary, mode)
      expect(t['--primary']).toBe(primary)
      expect(contrast(t['--primary']!, t['--primary-foreground']!)).toBeGreaterThanOrEqual(4.5)
      expect(contrast(t['--accent']!, t['--accent-foreground']!)).toBeGreaterThanOrEqual(4.5)
    }
  })
  it('escopa o CSS e troca de cor no tema escuro', () => {
    const css = brandCss('t1', { light: { primary: '#0044cc' }, dark: { primary: '#ffffff' } })
    expect(css).toContain('[data-brand="t1"]{--primary:#0044cc')
    expect(css).toContain('.dark [data-brand="t1"]{--primary:#ffffff')
  })
  it('mix interpola', () => {
    expect(mix('#000000', '#ffffff', 0.5)).toBe('#808080')
  })
})

describe('brandCss: entrada hostil', () => {
  it('descarta cor inválida e limpa o id', () => {
    const css = brandCss('a"]{x:y}/*', { light: { primary: 'red;}body{display:none' }, dark: { primary: '#ffffff' } })
    expect(css).not.toContain('display:none')
    expect(css).toContain('[data-brand="axy"]')
  })
})
