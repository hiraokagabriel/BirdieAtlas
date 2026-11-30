ALTER TABLE "athletes" ADD COLUMN "imported_from_athlete_id" text;--> statement-breakpoint
ALTER TABLE "athletes" ADD COLUMN "imported_from_tenant_id" text;--> statement-breakpoint
ALTER TABLE "athletes" ADD CONSTRAINT "athletes_imported_from_athlete_id_athletes_id_fk" FOREIGN KEY ("imported_from_athlete_id") REFERENCES "public"."athletes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "athletes" ADD CONSTRAINT "athletes_imported_from_tenant_id_tenants_id_fk" FOREIGN KEY ("imported_from_tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "athletes" ADD CONSTRAINT "athletes_imported_from_pair" CHECK (("athletes"."imported_from_athlete_id" IS NULL) = ("athletes"."imported_from_tenant_id" IS NULL));--> statement-breakpoint
CREATE UNIQUE INDEX "athletes_public_code_origin_unique" ON "athletes" USING btree ("public_code") WHERE imported_from_athlete_id IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "athletes_tenant_public_code_unique" ON "athletes" USING btree ("tenant_id","public_code") WHERE deleted_at IS NULL;--> statement-breakpoint
CREATE INDEX "athletes_public_code_idx" ON "athletes" USING btree ("public_code");--> statement-breakpoint
DROP INDEX "athletes_public_code_unique";
