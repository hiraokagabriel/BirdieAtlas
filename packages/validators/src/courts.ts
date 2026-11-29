import { z } from "zod";

/** Máximo de quadras de um torneio (o mesmo da agenda automática). */
export const MAX_COURTS = 32;

/** Quadras disponíveis no torneio; `null` limpa a configuração. */
export const courtCountSchema = z.number().int().min(1).max(MAX_COURTS).nullable();

/** Quadras exclusivas de uma categoria (números distintos); `null` desliga a exclusividade. */
export const categoryCourtsSchema = z
  .array(z.number().int().min(1).max(MAX_COURTS))
  .min(1, "Escolha ao menos uma quadra.")
  .max(MAX_COURTS)
  .refine((courts) => new Set(courts).size === courts.length, { message: "Quadra repetida." })
  .nullable();

/** Corpo de `POST /draws/matches/:matchId/call`: sem `courtNumber`, vai para a quadra livre há mais tempo. */
export const callMatchBodySchema = z.object({
  courtNumber: z.number().int().min(1).max(MAX_COURTS).optional(),
});
export type CallMatchBody = z.infer<typeof callMatchBodySchema>;
