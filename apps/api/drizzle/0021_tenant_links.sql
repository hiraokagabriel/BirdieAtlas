CREATE TYPE "public"."tenant_link_status" AS ENUM('pending', 'accepted', 'revoked');--> statement-breakpoint
CREATE TABLE "tenant_links" (
	"id" text PRIMARY KEY NOT NULL,
	"parent_tenant_id" text NOT NULL,
	"child_tenant_id" text NOT NULL,
	"status" "tenant_link_status" DEFAULT 'pending' NOT NULL,
	"accepted_at" timestamp,
	"revoked_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "tenant_links_not_self" CHECK ("tenant_links"."parent_tenant_id" <> "tenant_links"."child_tenant_id")
);
--> statement-breakpoint
ALTER TABLE "tenant_links" ADD CONSTRAINT "tenant_links_parent_tenant_id_tenants_id_fk" FOREIGN KEY ("parent_tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tenant_links" ADD CONSTRAINT "tenant_links_child_tenant_id_tenants_id_fk" FOREIGN KEY ("child_tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "tenant_links_pair_active_unique" ON "tenant_links" USING btree ("parent_tenant_id","child_tenant_id") WHERE status IN ('pending','accepted');--> statement-breakpoint
CREATE INDEX "tenant_links_child_idx" ON "tenant_links" USING btree ("child_tenant_id");