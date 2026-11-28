CREATE TABLE "dictionary_entries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"site_id" uuid NOT NULL,
	"word" text NOT NULL,
	"pos" text NOT NULL,
	"ipa_uk" text,
	"ipa_us" text,
	"definition" text,
	"translations" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"audio_uk_asset_id" uuid,
	"audio_us_asset_id" uuid,
	"audio_error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "dictionary_entries_word" UNIQUE("site_id","word","pos"),
	CONSTRAINT "dictionary_entries_word_length" CHECK (length("dictionary_entries"."word") between 1 and 100)
);
--> statement-breakpoint
CREATE TABLE "dictionary_settings" (
	"site_id" uuid PRIMARY KEY NOT NULL,
	"voice_uk" text,
	"voice_us" text,
	"paused" boolean DEFAULT false NOT NULL,
	"characters_used" integer,
	"characters_limit" integer,
	"usage_checked_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "revision_words" (
	"revision_id" uuid NOT NULL,
	"site_id" uuid NOT NULL,
	"block_id" text NOT NULL,
	"start" integer NOT NULL,
	"end" integer NOT NULL,
	"entry_id" uuid NOT NULL,
	"form" text,
	CONSTRAINT "revision_words_pk" PRIMARY KEY("revision_id","block_id","start"),
	CONSTRAINT "revision_words_span" CHECK ("revision_words"."start" >= 0 and "revision_words"."end" > "revision_words"."start")
);
--> statement-breakpoint
ALTER TABLE "dictionary_entries" ADD CONSTRAINT "dictionary_entries_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dictionary_entries" ADD CONSTRAINT "dictionary_entries_audio_uk_asset_id_media_assets_id_fk" FOREIGN KEY ("audio_uk_asset_id") REFERENCES "public"."media_assets"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dictionary_entries" ADD CONSTRAINT "dictionary_entries_audio_us_asset_id_media_assets_id_fk" FOREIGN KEY ("audio_us_asset_id") REFERENCES "public"."media_assets"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dictionary_settings" ADD CONSTRAINT "dictionary_settings_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "revision_words" ADD CONSTRAINT "revision_words_entry_id_dictionary_entries_id_fk" FOREIGN KEY ("entry_id") REFERENCES "public"."dictionary_entries"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "revision_words" ADD CONSTRAINT "revision_words_revision_fk" FOREIGN KEY ("revision_id","site_id") REFERENCES "public"."resource_revisions"("id","site_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "dictionary_entries_site_word" ON "dictionary_entries" USING btree ("site_id","word");--> statement-breakpoint
CREATE INDEX "revision_words_entry" ON "revision_words" USING btree ("entry_id");