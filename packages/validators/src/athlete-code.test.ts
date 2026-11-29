import { describe, expect, it } from "vitest";
import { ATHLETE_CODE_MAX, ATHLETE_CODE_MIN, isAthleteCode } from "./athlete-code.js";

describe("athlete code", () => {
  it("limites", () => {
    expect(ATHLETE_CODE_MIN).toBe(100000);
    expect(ATHLETE_CODE_MAX).toBe(999999);
  });

  it("aceita 6 dígitos começando em 1-9", () => {
    expect(isAthleteCode("123456")).toBe(true);
    expect(isAthleteCode("100000")).toBe(true);
    expect(isAthleteCode("999999")).toBe(true);
  });

  it.each(["023456", "12345", "1234567", "12a456", " 123456", "", "000000"])("recusa %j", (s) => {
    expect(isAthleteCode(s)).toBe(false);
  });
});
