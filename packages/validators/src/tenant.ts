import { z } from "zod";

export const TENANT_TYPES = ["confederation", "federation", "club", "private"] as const;
export type TenantType = (typeof TENANT_TYPES)[number];

export const tenantTypeSchema = z.enum(TENANT_TYPES);
export const tenantSlugSchema = z.string().regex(/^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/, "Slug inválido.");
export const tenantPinSchema = z.string().trim().min(8, "O PIN precisa de pelo menos 8 caracteres.").max(64);

const tenantNameSchema = z.string().trim().min(1, "Informe o nome.").max(120);

export const createTenantSchema = z.object({
  name: tenantNameSchema,
  slug: tenantSlugSchema,
  type: tenantTypeSchema,
  country: z.string().trim().min(2).max(2).default("BR"),
  logoUrl: z.string().url().optional(),
  pin: tenantPinSchema,
});

// Slug é imutável e o PIN tem rota própria: strict recusa os dois.
export const updateTenantSchema = z
  .object({
    name: tenantNameSchema.optional(),
    type: tenantTypeSchema.optional(),
    country: z.string().trim().min(2).max(2).optional(),
    logoUrl: z.string().url().optional(),
  })
  .strict();
