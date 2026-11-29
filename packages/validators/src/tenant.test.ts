import { describe, expect, it } from "vitest";
import {
  TENANT_TYPES,
  createTenantSchema,
  tenantPinSchema,
  tenantSlugSchema,
  tenantTypeSchema,
  updateTenantSchema,
} from "./tenant.js";

const validCreate = { name: "Federação Paulista", slug: "fpb-sp", type: "federation", pin: "12345678" };

describe("tenantTypeSchema", () => {
  it("lista os tipos na ordem", () => {
    expect(TENANT_TYPES).toEqual(["confederation", "federation", "club", "private"]);
  });

  it("aceita cada tipo", () => {
    for (const t of TENANT_TYPES) expect(tenantTypeSchema.parse(t)).toBe(t);
  });

  it("recusa tipo desconhecido", () => {
    expect(tenantTypeSchema.safeParse("league").success).toBe(false);
  });
});

describe("tenantSlugSchema", () => {
  it("aceita slug válido", () => {
    expect(tenantSlugSchema.parse("fpb-sp")).toBe("fpb-sp");
    expect(tenantSlugSchema.parse("a")).toBe("a");
  });

  it("aceita 40 caracteres e recusa 41", () => {
    expect(tenantSlugSchema.safeParse("a".repeat(40)).success).toBe(true);
    expect(tenantSlugSchema.safeParse("a".repeat(41)).success).toBe(false);
  });

  it.each(["-x", "x-", "X", "a_b", "", "a b"])("recusa %j", (s) => {
    expect(tenantSlugSchema.safeParse(s).success).toBe(false);
  });
});

describe("tenantPinSchema", () => {
  it("aceita de 8 a 64 caracteres", () => {
    expect(tenantPinSchema.safeParse("1".repeat(8)).success).toBe(true);
    expect(tenantPinSchema.safeParse("1".repeat(64)).success).toBe(true);
  });

  it("recusa 7 e 65 caracteres", () => {
    expect(tenantPinSchema.safeParse("1".repeat(7)).success).toBe(false);
    expect(tenantPinSchema.safeParse("1".repeat(65)).success).toBe(false);
  });

  it("aplica trim antes de medir", () => {
    expect(tenantPinSchema.parse("  12345678  ")).toBe("12345678");
    expect(tenantPinSchema.safeParse("  1234567  ").success).toBe(false);
  });
});

describe("createTenantSchema", () => {
  it("aceita o mínimo e aplica country BR", () => {
    expect(createTenantSchema.parse(validCreate)).toEqual({ ...validCreate, country: "BR" });
  });

  it("mantém country e logoUrl informados", () => {
    const out = createTenantSchema.parse({ ...validCreate, country: "AR", logoUrl: "https://x.com/l.png" });
    expect(out.country).toBe("AR");
    expect(out.logoUrl).toBe("https://x.com/l.png");
  });

  it("aplica trim em name", () => {
    expect(createTenantSchema.parse({ ...validCreate, name: "  Clube  " }).name).toBe("Clube");
  });

  it("recusa name vazio ou só espaços", () => {
    expect(createTenantSchema.safeParse({ ...validCreate, name: "   " }).success).toBe(false);
    expect(createTenantSchema.safeParse({ ...validCreate, name: "" }).success).toBe(false);
  });

  it("recusa name ausente", () => {
    const { name: _name, ...rest } = validCreate;
    expect(createTenantSchema.safeParse(rest).success).toBe(false);
  });

  it("recusa logoUrl que não é URL", () => {
    expect(createTenantSchema.safeParse({ ...validCreate, logoUrl: "nao-e-url" }).success).toBe(false);
  });

  it("recusa slug, type e pin inválidos", () => {
    expect(createTenantSchema.safeParse({ ...validCreate, slug: "-x" }).success).toBe(false);
    expect(createTenantSchema.safeParse({ ...validCreate, type: "league" }).success).toBe(false);
    expect(createTenantSchema.safeParse({ ...validCreate, pin: "1234" }).success).toBe(false);
  });
});

describe("updateTenantSchema", () => {
  it("aceita campos opcionais", () => {
    expect(updateTenantSchema.parse({})).toEqual({});
    expect(updateTenantSchema.parse({ name: " Novo ", type: "club", country: "BR", logoUrl: "https://x.com/l.png" })).toEqual({
      name: "Novo",
      type: "club",
      country: "BR",
      logoUrl: "https://x.com/l.png",
    });
  });

  it("recusa slug (strict)", () => {
    expect(updateTenantSchema.safeParse({ slug: "novo-slug" }).success).toBe(false);
  });

  it("recusa pin (strict)", () => {
    expect(updateTenantSchema.safeParse({ pin: "12345678" }).success).toBe(false);
  });

  it("recusa name vazio", () => {
    expect(updateTenantSchema.safeParse({ name: "  " }).success).toBe(false);
  });
});
