CREATE TYPE "public"."tenant_type" AS ENUM('confederation', 'federation', 'club', 'private');--> statement-breakpoint
ALTER TABLE "tenants" ADD COLUMN "type" "tenant_type" DEFAULT 'federation' NOT NULL;--> statement-breakpoint
ALTER TABLE "tenants" ADD COLUMN "admin_pin_hash" text;--> statement-breakpoint
DROP INDEX "clubs_slug_unique";--> statement-breakpoint
DROP INDEX "tournaments_slug_unique";--> statement-breakpoint
CREATE UNIQUE INDEX "clubs_tenant_slug_unique" ON "clubs" USING btree ("tenant_id","slug") WHERE deleted_at IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "tournaments_tenant_slug_unique" ON "tournaments" USING btree ("tenant_id","slug") WHERE deleted_at IS NULL;--> statement-breakpoint
-- Colunas de athletes nascem nulas, são preenchidas e só então viram NOT NULL.
ALTER TABLE "athletes" ADD COLUMN "tenant_id" text;--> statement-breakpoint
ALTER TABLE "athletes" ADD COLUMN "public_code" integer;--> statement-breakpoint
-- tenant_id: avulso (guest_tenant_id), clube da afiliação ativa mais recente, clube de qualquer afiliação,
-- torneio da primeira inscrição (simples ou dupla), tenant da dupla, tenant mais antigo.
UPDATE "athletes" AS a SET "tenant_id" = COALESCE(
  a."guest_tenant_id",
  (SELECT c."tenant_id" FROM "athlete_affiliations" af JOIN "clubs" c ON c."id" = af."club_id"
    WHERE af."athlete_id" = a."id" AND af."ended_at" IS NULL
    ORDER BY af."started_at" DESC, af."created_at" DESC LIMIT 1),
  (SELECT c."tenant_id" FROM "athlete_affiliations" af JOIN "clubs" c ON c."id" = af."club_id"
    WHERE af."athlete_id" = a."id"
    ORDER BY af."started_at" DESC, af."created_at" DESC LIMIT 1),
  (SELECT t."tenant_id" FROM (
      SELECT r."athlete_id", r."category_id", r."created_at" FROM "tournament_registrations" r WHERE r."athlete_id" = a."id"
      UNION ALL
      SELECT p."athlete1_id", r."category_id", r."created_at" FROM "tournament_registrations" r JOIN "pairs" p ON p."id" = r."pair_id" WHERE p."athlete1_id" = a."id"
      UNION ALL
      SELECT p."athlete2_id", r."category_id", r."created_at" FROM "tournament_registrations" r JOIN "pairs" p ON p."id" = r."pair_id" WHERE p."athlete2_id" = a."id"
    ) x
    JOIN "tournament_categories" tc ON tc."id" = x."category_id"
    JOIN "tournaments" t ON t."id" = tc."tournament_id"
    ORDER BY x."created_at" LIMIT 1),
  (SELECT p."tenant_id" FROM "pairs" p WHERE p."athlete1_id" = a."id" OR p."athlete2_id" = a."id"
    ORDER BY p."created_at" LIMIT 1),
  (SELECT "id" FROM "tenants" ORDER BY "created_at", "id" LIMIT 1)
);--> statement-breakpoint
-- public_code: 6 dígitos distintos, sorteados (o código não é segredo).
UPDATE "athletes" AS a SET "public_code" = codes."code"
FROM (
  SELECT n."id", g."code"
  FROM (SELECT "id", row_number() OVER (ORDER BY random()) AS rn FROM "athletes") n
  JOIN (SELECT "code", row_number() OVER (ORDER BY random()) AS rn FROM generate_series(100000, 999999) AS "code") g ON g.rn = n.rn
) codes
WHERE a."id" = codes."id";--> statement-breakpoint
ALTER TABLE "athletes" ALTER COLUMN "tenant_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "athletes" ALTER COLUMN "public_code" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "athletes" ADD CONSTRAINT "athletes_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "athletes" ADD CONSTRAINT "athletes_public_code_range" CHECK ("athletes"."public_code" BETWEEN 100000 AND 999999);--> statement-breakpoint
CREATE INDEX "athletes_tenant_idx" ON "athletes" USING btree ("tenant_id");--> statement-breakpoint
CREATE UNIQUE INDEX "athletes_public_code_unique" ON "athletes" USING btree ("public_code");
