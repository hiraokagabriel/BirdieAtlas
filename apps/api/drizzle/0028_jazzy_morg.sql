ALTER TYPE "public"."match_status" ADD VALUE 'cancelled';--> statement-breakpoint
ALTER TABLE "matches" ADD COLUMN "cancel_reason" text;