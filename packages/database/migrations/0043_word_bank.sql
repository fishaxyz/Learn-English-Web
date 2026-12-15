ALTER TABLE "dictionary_entries" ADD COLUMN "common_rank" integer;--> statement-breakpoint
ALTER TABLE "dictionary_entries" ADD COLUMN "common_list" text;--> statement-breakpoint
ALTER TABLE "dictionary_entries" ADD COLUMN "common_definition" text;--> statement-breakpoint
ALTER TABLE "dictionary_settings" ADD COLUMN "details_chunks_left" integer DEFAULT 0 NOT NULL;