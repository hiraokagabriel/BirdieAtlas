import type { TournamentBranding } from '@birdie-atlas/validators'

// Identidade visual do campeonato: de uma cor principal por tema saem as cores da interface (texto sobre a cor, tom
// forte, realce, anel de foco). Tudo calculado aqui, com checagem de contraste, para o organizador não quebrar a leitura.

export const DEFAULT_BRANDING: TournamentBranding = { light: { primary: '#2f6f4c' }, dark: { primary: '#5bbd88' }, logoImageId: null }

// Fundos de página dos dois temas (aproximados dos tokens `--background` de globals.css).
export const PAGE_BG = { light: '#fbfaf6', dark: '#0f1512' } as const
const INK = '#000000'
const PAPER = '#ffffff'

type Rgb = [number, number, number]

export function hexToRgb(hex: string): Rgb {
  const n = parseInt(hex.slice(1), 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

export function rgbToHex([r, g, b]: Rgb): string {
  return `#${[r, g, b].map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('')}`
}

function luminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map((v) => {
    const c = v / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  }) as Rgb
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** Razão de contraste WCAG entre duas cores (1 a 21). */
export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number]
  return (hi + 0.05) / (lo + 0.05)
}

/** Mistura `a` com `b`: `t` = 0 devolve `a`, 1 devolve `b`. */
export function mix(a: string, b: string, t: number): string {
  const [x, y] = [hexToRgb(a), hexToRgb(b)]
  return rgbToHex([0, 1, 2].map((i) => x[i]! + (y[i]! - x[i]!) * t) as Rgb)
}

/** Texto sobre a cor: o que tiver mais contraste entre quase-preto e branco (sempre passa de 4,5:1). */
export function textOn(hex: string): string {
  return contrast(hex, INK) >= contrast(hex, PAPER) ? INK : PAPER
}

/** Aproxima `color` de preto ou branco, o que ajudar, até chegar ao contraste mínimo contra `against`. */
export function ensureContrast(color: string, against: string, min: number): string {
  const target = luminance(against) > 0.4 ? '#000000' : '#ffffff'
  let out = color
  for (let step = 1; step <= 20 && contrast(out, against) < min; step++) out = mix(color, target, step / 20)
  return out
}

export type BrandMode = 'light' | 'dark'

/** A cor principal também vira texto e link sobre o fundo da página: exige 4,5:1 (WCAG AA). Devolve o aviso ou null. */
export function primaryProblem(hex: string, mode: BrandMode): string | null {
  const ratio = contrast(hex, PAGE_BG[mode])
  if (ratio >= 4.5) return null
  return mode === 'light'
    ? `Cor clara demais para o tema claro (contraste ${ratio.toFixed(1)}:1, o mínimo é 4,5:1). Escolha um tom mais escuro.`
    : `Cor escura demais para o tema escuro (contraste ${ratio.toFixed(1)}:1, o mínimo é 4,5:1). Escolha um tom mais claro.`
}

/** Variáveis CSS do tema, derivadas da cor principal. */
export function brandTokens(primary: string, mode: BrandMode): Record<string, string> {
  const bg = PAGE_BG[mode]
  const strong = mode === 'light' ? mix(primary, '#000000', 0.12) : mix(primary, '#ffffff', 0.12)
  const accent = mix(bg, primary, mode === 'light' ? 0.14 : 0.22)
  return {
    '--primary': primary,
    '--primary-foreground': textOn(primary),
    '--primary-strong': strong,
    '--ring': primary,
    '--accent': accent,
    '--accent-foreground': ensureContrast(mix(primary, mode === 'light' ? '#000000' : '#ffffff', 0.35), accent, 4.5),
  }
}

const declarations = (tokens: Record<string, string>) => Object.entries(tokens).map(([k, v]) => `${k}:${v}`).join(';')

/** CSS que aplica a identidade só dentro de `[data-brand="<scope>"]`, nos dois temas. `scope` é um id interno (sem aspas). */
export function brandCss(scope: string, branding: TournamentBranding): string {
  // Defesa em profundidade: o que vai para dentro do CSS tem de ser cor ou id simples, venha de onde vier.
  const safe = (value: string, mode: BrandMode) => (/^#[0-9a-f]{6}$/i.test(value) ? value.toLowerCase() : DEFAULT_BRANDING[mode].primary)
  const id = scope.replace(/[^\w-]/g, '')
  const light = declarations(brandTokens(safe(branding.light.primary, 'light'), 'light'))
  const dark = declarations(brandTokens(safe(branding.dark.primary, 'dark'), 'dark'))
  return `[data-brand="${id}"]{${light}}.dark [data-brand="${id}"]{${dark}}`
}

export interface ShareTheme {
  /** Fundo da imagem, do canto de cima ao de baixo. */
  from: string
  to: string
  /** Texto sobre o fundo, e o mesmo mais suave (datas, rodapé). */
  fg: string
  soft: string
  /** Cor de destaque sobre o painel claro (título do painel): a cor principal do tema claro, que já passou de 4,5:1 contra o papel. */
  accent: string
}

/** Cores de uma imagem de compartilhamento (estática, sem alternar claro e escuro): usa a cor do tema claro. `null` = visual padrão. */
export function shareTheme(branding: TournamentBranding | null | undefined): ShareTheme | null {
  if (!branding) return null
  const primary = branding.light.primary
  const fg = textOn(primary)
  // O degradê se afasta do texto: com texto branco escurece, com texto preto clareia, e o contraste se mantém nos dois pontos.
  const to = fg === PAPER ? mix(primary, '#000000', 0.45) : mix(primary, '#ffffff', 0.35)
  return { from: primary, to, fg, soft: mix(fg, primary, 0.15), accent: primary }
}
