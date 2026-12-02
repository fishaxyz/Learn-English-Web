CREATE TABLE "architecture_state" (
	"id" text PRIMARY KEY NOT NULL,
	"snapshot" jsonb,
	"changes" jsonb,
	"synced_at" timestamp with time zone,
	"synced_by" uuid,
	"sync_started_at" timestamp with time zone,
	"stats" jsonb,
	"stats_at" timestamp with time zone,
	"access_roles" "site_role"[] DEFAULT '{"OWNER"}' NOT NULL
);
--> statement-breakpoint
ALTER TABLE "architecture_state" ADD CONSTRAINT "architecture_state_synced_by_users_id_fk" FOREIGN KEY ("synced_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;