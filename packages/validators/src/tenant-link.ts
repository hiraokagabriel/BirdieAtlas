import { z } from "zod";

export const TENANT_LINK_STATUSES = ["pending", "accepted", "revoked"] as const;
export type TenantLinkStatus = (typeof TENANT_LINK_STATUSES)[number];

export const tenantLinkStatusSchema = z.enum(TENANT_LINK_STATUSES);

// O pai é sempre o perfil da requisição: o corpo só diz o filho.
export const createTenantLinkSchema = z
  .object({ childTenantId: z.string().trim().min(1, "Escolha o perfil filho.") })
  .strict();
