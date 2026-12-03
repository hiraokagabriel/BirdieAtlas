import { describe, expect, it } from "vitest";
import { isFeminineDiscipline, MAX_QUALIFIER_SLOTS, maxQualifierSlotsFor, qualifierLabel, qualifierSlotsSchema } from "./qualifier.js";

describe("qualifier slots", () => {
  it("MAX_QUALIFIER_SLOTS é 8", () => {
    expect(MAX_QUALIFIER_SLOTS).toBe(8);
  });

  it("aceita origem e quantidade de 1 a 8", () => {
    expect(qualifierSlotsSchema.parse({ sourceCategoryId: "c1", count: 1 })).toEqual({ sourceCategoryId: "c1", count: 1 });
    expect(qualifierSlotsSchema.parse({ sourceCategoryId: "c1", count: 8 })).toEqual({ sourceCategoryId: "c1", count: 8 });
  });

  it("recusa count 0, 9, fracionário e sem origem", () => {
    expect(qualifierSlotsSchema.safeParse({ sourceCategoryId: "c1", count: 0 }).success).toBe(false);
    expect(qualifierSlotsSchema.safeParse({ sourceCategoryId: "c1", count: 9 }).success).toBe(false);
    expect(qualifierSlotsSchema.safeParse({ sourceCategoryId: "c1", count: 1.5 }).success).toBe(false);
    expect(qualifierSlotsSchema.safeParse({ sourceCategoryId: "", count: 2 }).success).toBe(false);
    expect(qualifierSlotsSchema.safeParse({ count: 2 }).success).toBe(false);
  });

  it("é strict: recusa campo extra", () => {
    expect(qualifierSlotsSchema.safeParse({ sourceCategoryId: "c1", count: 2, tenantId: "x" }).success).toBe(false);
  });
});

describe("maxQualifierSlotsFor", () => {
  it.each([
    ["single_elimination", 2],
    ["group_then_elimination", 2],
    ["double_elimination", 4],
    ["round_robin", 8],
    ["swiss", 8],
  ])("%s comporta %i vagas", (drawType, max) => {
    expect(maxQualifierSlotsFor(drawType)).toBe(max);
  });
});

describe("qualifierLabel", () => {
  it("masculino", () => {
    expect(qualifierLabel(1, "Simples A", false)).toBe("Campeão de Simples A");
    expect(qualifierLabel(2, "Simples A", false)).toBe("Vice de Simples A");
    expect(qualifierLabel(3, "Simples A", false)).toBe("3º de Simples A");
  });

  it("feminino", () => {
    expect(qualifierLabel(1, "Simples Feminino A", true)).toBe("Campeã de Simples Feminino A");
    expect(qualifierLabel(2, "Simples Feminino A", true)).toBe("Vice de Simples Feminino A");
    expect(qualifierLabel(3, "Simples Feminino A", true)).toBe("3ª de Simples Feminino A");
  });
});

describe("isFeminineDiscipline", () => {
  it("WS e WD são femininas; as demais não", () => {
    expect(isFeminineDiscipline("WS")).toBe(true);
    expect(isFeminineDiscipline("WD")).toBe(true);
    expect(isFeminineDiscipline("MS")).toBe(false);
    expect(isFeminineDiscipline("XD")).toBe(false);
  });
});
