import { z } from 'zod'

// Identidade visual do campeonato: uma cor principal para cada tema (claro e escuro) e um logo opcional.
// As demais cores da interface (texto sobre a cor, realce, anel de foco) saem dessa cor no web.

export const hexColorSchema = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Use uma cor no formato #RRGGBB.').transform((v) => v.toLowerCase())

export const tournamentBrandingSchema = z.object({
  light: z.object({ primary: hexColorSchema }),
  dark: z.object({ primary: hexColorSchema }),
  /** Imagem enviada em `POST /images`. Nulo: sem logo. */
  logoImageId: z.string().min(1).max(64).nullable().optional(),
})

export type TournamentBranding = z.infer<typeof tournamentBrandingSchema>

/** Imagens enviadas: só estes formatos, já comprimidas no navegador. Limite do arquivo gravado. */
export const IMAGE_MIME_TYPES = ['image/webp', 'image/png', 'image/jpeg'] as const
export const IMAGE_MAX_BYTES = 512 * 1024
