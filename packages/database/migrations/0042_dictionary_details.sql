ALTER TABLE "dictionary_entries" ADD COLUMN "details" jsonb;--> statement-breakpoint
ALTER TABLE "dictionary_entries" ADD COLUMN "details_error" text;--> statement-breakpoint
ALTER TABLE "dictionary_reference" ADD COLUMN "senses" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "dictionary_reference" ADD COLUMN "synonyms" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "dictionary_reference" ADD COLUMN "family" jsonb DEFAULT '[]'::jsonb NOT NULL;