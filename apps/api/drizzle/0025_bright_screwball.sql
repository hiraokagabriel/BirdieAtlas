ALTER TABLE "matches" ADD COLUMN "slot1_source" jsonb;--> statement-breakpoint
ALTER TABLE "matches" ADD COLUMN "slot2_source" jsonb;--> statement-breakpoint
ALTER TABLE "tournaments" ADD COLUMN "last_schedule_params" jsonb;