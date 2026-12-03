import { describe, expect, it } from "vitest";
import {
  TOURNAMENT_LEVELS,
  TOURNAMENT_LEVEL_LABELS,
  TOURNAMENT_STATUSES,
  TOURNAMENT_STATUS_LABELS,
  canTransitionTournament,
  dedicatedTransitionEndpoint,
  isTournamentRevert,
  tournamentTransitionBodySchema,
} from "./tournament.js";

describe("tournament lifecycle", () => {
  it("advances in order", () => {
    expect(canTransitionTournament("draft", "registration_open")).toBe(true);
    expect(canTransitionTournament("registration_open", "registration_closed")).toBe(true);
    expect(canTransitionTournament("registration_closed", "in_progress")).toBe(true);
    expect(canTransitionTournament("in_progress", "completed")).toBe(true);
  });

  it("goes back exactly one step before completed", () => {
    expect(canTransitionTournament("registration_open", "draft")).toBe(true);
    expect(canTransitionTournament("registration_closed", "registration_open")).toBe(true);
    expect(canTransitionTournament("in_progress", "registration_closed")).toBe(true);
    expect(isTournamentRevert("registration_closed", "registration_open")).toBe(true);
    expect(isTournamentRevert("registration_open", "registration_closed")).toBe(false);
    expect(isTournamentRevert("completed", "in_progress")).toBe(false);
    expect(isTournamentRevert("cancelled", "draft")).toBe(false);
  });

  it("does not skip, and only reopen leaves completed", () => {
    expect(canTransitionTournament("draft", "in_progress")).toBe(false);
    expect(canTransitionTournament("in_progress", "registration_open")).toBe(false);
    expect(canTransitionTournament("registration_closed", "draft")).toBe(false);
    expect(canTransitionTournament("completed", "in_progress")).toBe(true);
    expect(canTransitionTournament("completed", "draft")).toBe(false);
  });

  it("cancels from any state before completed and nothing leaves cancelled", () => {
    for (const status of ["draft", "registration_open", "registration_closed", "in_progress"] as const) {
      expect(canTransitionTournament(status, "cancelled")).toBe(true);
    }
    expect(canTransitionTournament("completed", "cancelled")).toBe(false);
    for (const status of TOURNAMENT_STATUSES) {
      expect(canTransitionTournament("cancelled", status)).toBe(false);
    }
  });

  it("routes finalize and reopen to their own endpoints", () => {
    expect(dedicatedTransitionEndpoint("in_progress", "completed")).toBe("finalize");
    expect(dedicatedTransitionEndpoint("completed", "in_progress")).toBe("reopen");
    expect(dedicatedTransitionEndpoint("draft", "registration_open")).toBeNull();
  });

  it("validates the transition body", () => {
    expect(tournamentTransitionBodySchema.safeParse({ to: "registration_open" }).success).toBe(true);
    expect(tournamentTransitionBodySchema.safeParse({ to: "archived" }).success).toBe(false);
    expect(tournamentTransitionBodySchema.safeParse({ to: "draft", extra: 1 }).success).toBe(false);
  });
});

describe("tournament labels", () => {
  it("has a Portuguese label for every level and status", () => {
    for (const level of TOURNAMENT_LEVELS) {
      expect(TOURNAMENT_LEVEL_LABELS[level]).toMatch(/\S/);
    }
    for (const status of TOURNAMENT_STATUSES) {
      expect(TOURNAMENT_STATUS_LABELS[status]).toMatch(/\S/);
    }
    expect(TOURNAMENT_LEVEL_LABELS.international).toBe("Internacional");
    expect(TOURNAMENT_LEVEL_LABELS.state).toBe("Estadual");
  });
});
