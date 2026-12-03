import { z } from "zod";

/** Máximo de vagas que uma categoria pode reservar para colocados de outra (o teto absoluto). */
export const MAX_QUALIFIER_SLOTS = 8;

/** Quantas vagas a categoria de origem comporta, pelo formato dela. Formato desconhecido comporta nenhuma. */
const QUALIFIER_LIMIT_BY_DRAW_TYPE: Partial<Record<string, number>> = {
  single_elimination: 2,
  group_then_elimination: 2,
  double_elimination: 4,
  round_robin: 8,
  swiss: 8,
};

export function maxQualifierSlotsFor(drawType: string): number {
  return QUALIFIER_LIMIT_BY_DRAW_TYPE[drawType] ?? 0;
}

/** Vagas de outra categoria: categoria de origem e quantidade (1 a 8). `null` no PATCH desliga a regra. */
export const qualifierSlotsSchema = z
  .object({
    sourceCategoryId: z.string().min(1, "Escolha a categoria de origem."),
    count: z
      .number({ invalid_type_error: "Informe quantas vagas reservar." })
      .int("A quantidade de vagas é um número inteiro.")
      .min(1, "Reserve ao menos uma vaga.")
      .max(MAX_QUALIFIER_SLOTS, `No máximo ${MAX_QUALIFIER_SLOTS} vagas.`),
  })
  .strict();
export type QualifierSlots = z.infer<typeof qualifierSlotsSchema>;

/** Disciplinas femininas: o rótulo usa "Campeã" e "3ª". */
export function isFeminineDiscipline(discipline: string): boolean {
  return discipline === "WS" || discipline === "WD";
}

/** Rótulo de uma vaga, ex.: "Campeão de Simples A" ou "Vice de Simples A". */
export function qualifierLabel(placement: number, sourceName: string, feminine: boolean): string {
  if (placement === 1) return `${feminine ? "Campeã" : "Campeão"} de ${sourceName}`;
  if (placement === 2) return `Vice de ${sourceName}`;
  return `${placement}${feminine ? "ª" : "º"} de ${sourceName}`;
}
