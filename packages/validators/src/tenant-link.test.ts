import { describe, expect, it } from "vitest";
import {
  TENANT_LINK_STATUSES,
  createTenantLinkSchema,
  tenantLinkStatusSchema,
} from "./tenant-link.js";

describe("tenantLinkStatusSchema", () => {
  it("lista as situações na ordem", () => {
    expect(TENANT_LINK_STATUSES).toEqual(["pending", "accepted", "revoked"]);
  });

  it("aceita cada situação", () => {
    for (const s of TENANT_LINK_STATUSES) expect(tenantLinkStatusSchema.parse(s)).toBe(s);
  });

  it("recusa situação desconhecida", () => {
    expect(tenantLinkStatusSchema.safeParse("rejected").success).toBe(false);
  });
});

describe("createTenantLinkSchema", () => {
  it("aceita childTenantId", () => {
    expect(createTenantLinkSchema.parse({ childTenantId: "t1" })).toEqual({ childTenantId: "t1" });
  });

  it("apara espaços do childTenantId", () => {
    expect(createTenantLinkSchema.parse({ childTenantId: "  t1  " })).toEqual({ childTenantId: "t1" });
  });

  it("recusa childTenantId vazio ou só espaços", () => {
    expect(createTenantLinkSchema.safeParse({ childTenantId: "" }).success).toBe(false);
    expect(createTenantLinkSchema.safeParse({ childTenantId: "   " }).success).toBe(false);
  });

  it("recusa childTenantId ausente", () => {
    expect(createTenantLinkSchema.safeParse({}).success).toBe(false);
  });

  it("recusa chave extra parentTenantId (strict)", () => {
    expect(createTenantLinkSchema.safeParse({ childTenantId: "t1", parentTenantId: "t2" }).success).toBe(false);
  });
});
