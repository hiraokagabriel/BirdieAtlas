import { z } from "zod";
import { MAX_COURTS } from "./courts.js";

const TIME_OF_DAY = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Minutos desde 00:00 para "HH:mm"; `null` quando o texto é inválido. */
export function parseTimeOfDay(value: string): number | null {
  if (!TIME_OF_DAY.test(value)) return null;
  const [h, m] = value.split(":").map(Number);
  return (h as number) * 60 + (m as number);
}

const minutes = z.number().int().min(5).max(240);

/**
 * Corpo de `POST /tournaments/:id/schedule/auto`.
 *
 * `startAt` é um instante ISO 8601 com deslocamento (`Z` ou `-03:00`). O deslocamento de `startAt`
 * também define o fuso em que `dayStartsAt` e `dayEndsAt` ("HH:mm") são lidos. O web envia o
 * deslocamento local do navegador.
 */
export const autoScheduleBodySchema = z
  .object({
    courts: z.number().int().min(1).max(MAX_COURTS),
    startAt: z.string().datetime({ offset: true }),
    /** Duração padrão das partidas sem `phaseMinutes` próprio. Opcional (40). */
    matchMinutes: z.number().int().min(5).max(240).default(40),
    restMinutes: z.number().int().min(0).max(240),
    reschedule: z.boolean().default(false),
    dayStartsAt: z.string().regex(TIME_OF_DAY, "Use o formato HH:mm.").optional(),
    dayEndsAt: z.string().regex(TIME_OF_DAY, "Use o formato HH:mm.").optional(),
    /** Duração por fase: ligado, cada partida dura `phaseMinutes` da sua fase ou a estimativa da pontuação dela. */
    estimateByScoring: z.boolean().default(false),
    phaseMinutes: z.object({ groups: minutes.optional(), knockout: minutes.optional(), semifinal: minutes.optional(), final: minutes.optional() }).strict().optional(),
    /** Pausas diárias (ex.: almoço): nenhuma partida atravessa uma pausa. */
    breaks: z.array(z.object({
      start: z.string().regex(TIME_OF_DAY, "Use o formato HH:mm."),
      end: z.string().regex(TIME_OF_DAY, "Use o formato HH:mm."),
    })).max(5).default([]),
    /** Só planeja as partidas desta fase (`groups` = fase de grupos; `knockout` = o resto) e destas categorias. */
    phase: z.enum(["all", "groups", "knockout"]).default("all"),
    categoryIds: z.array(z.string().trim().min(1)).max(500).optional(),
    /**
     * Modo avançado: início de cada rodada, por categoria. A lista segue a ordem de jogo (posição 0 = rodada 1, a
     * primeira jogada); "HH:mm" no dia de `startAt` (e no fuso dele), `null` = sem exigência. A partida nunca
     * começa antes do início da sua rodada, mas pode começar depois (quadras, descanso, rodada anterior).
     */
    roundStarts: z.record(z.string().trim().min(1), z.array(z.string().regex(TIME_OF_DAY, "Use o formato HH:mm.").nullable()).max(64)).default({}),
    /**
     * Só planeja estas rodadas da eliminatória, contadas a partir da final: 1 = final (e 3º lugar), 2 = semifinais,
     * 3 = quartas... Fase de grupos, suíço e todos contra todos ficam de fora. Combina com `singleDay` para montar a
     * agenda de um dia só (ex.: as finais no domingo).
     */
    rounds: z.array(z.number().int().min(1).max(8)).min(1).max(8).optional(),
    /** Só usa o dia de `startAt`: a partida que não cabe nele (janela, quadras, descanso) fica sem horário. */
    singleDay: z.boolean().optional(),
    dryRun: z.boolean().default(true),
    /**
     * Só lista, sem horário nem quadra, as partidas pendentes das categorias que ainda não têm nenhuma partida
     * com horário (para conferência e montagem manual). Nunca grava, com ou sem `dryRun`.
     */
    listOnly: z.boolean().optional(),
  })
  .superRefine((body, ctx) => {
    body.breaks.forEach((b, i) => {
      if ((parseTimeOfDay(b.end) as number) <= (parseTimeOfDay(b.start) as number)) {
        ctx.addIssue({ code: "custom", path: ["breaks", i, "end"], message: "O fim da pausa deve ser depois do início." });
      }
    });
    if (body.dayStartsAt && body.dayEndsAt) {
      const start = parseTimeOfDay(body.dayStartsAt) as number;
      const end = parseTimeOfDay(body.dayEndsAt) as number;
      if (end <= start) {
        ctx.addIssue({ code: "custom", path: ["dayEndsAt"], message: "O fim do dia deve ser depois do início." });
      } else if (end - start < body.matchMinutes) {
        ctx.addIssue({ code: "custom", path: ["dayEndsAt"], message: "A janela diária é menor que a duração da partida." });
      }
    }
  });

export type AutoScheduleBody = z.infer<typeof autoScheduleBodySchema>;
export type AutoScheduleInput = z.input<typeof autoScheduleBodySchema>;

/** Deslocamento UTC, em minutos, de um ISO com `Z` ou `±HH:mm` (ex.: "-03:00" → -180). */
export function utcOffsetMinutesFromIso(iso: string): number {
  const match = /([+-])(\d{2}):(\d{2})$/.exec(iso);
  if (!match) return 0;
  const sign = match[1] === "-" ? -1 : 1;
  return sign * (Number(match[2]) * 60 + Number(match[3]));
}

/** Teto de partidas por chamada de remoção em lote: cobre um torneio grande com folga. */
export const CLEAR_SCHEDULE_MAX_MATCHES = 2000;

export const clearScheduleBodySchema = z.object({
  matchIds: z.array(z.string().uuid()).min(1).max(CLEAR_SCHEDULE_MAX_MATCHES),
});

export type ClearScheduleBody = z.infer<typeof clearScheduleBodySchema>;
