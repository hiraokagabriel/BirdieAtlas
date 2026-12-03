import { describe, expect, it } from "vitest";
import { LIVE_STALE_MS, freshLiveMatches } from "./live.js";

describe("freshLiveMatches", () => {
  const now = Date.parse("2026-12-03T12:00:00Z");
  const at = (offsetMs: number) => ({ updatedAt: new Date(now - offsetMs).toISOString() });
  it("descarta partida parada há mais de 2 h e mantém a de exatamente 2 h", () => {
    const fresh = at(60_000);
    const edge = at(LIVE_STALE_MS);
    const stale = at(LIVE_STALE_MS + 1_000);
    expect(freshLiveMatches([fresh, edge, stale], now)).toEqual([fresh, edge]);
  });
});
