CREATE TABLE "dictionary_phrases" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"site_id" uuid NOT NULL,
	"text" text NOT NULL,
	"key" text NOT NULL,
	"audio_uk_asset_id" uuid,
	"audio_us_asset_id" uuid,
	"audio_provider" text,
	"audio_error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "dictionary_phrases_key" UNIQUE("site_id","key"),
	CONSTRAINT "dictionary_phrases_text" CHECK (length("dictionary_phrases"."text") between 1 and 600)
);
--> statement-breakpoint
ALTER TABLE "dictionary_phrases" ADD CONSTRAINT "dictionary_phrases_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dictionary_phrases" ADD CONSTRAINT "dictionary_phrases_audio_uk_asset_id_media_assets_id_fk" FOREIGN KEY ("audio_uk_asset_id") REFERENCES "public"."media_assets"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dictionary_phrases" ADD CONSTRAINT "dictionary_phrases_audio_us_asset_id_media_assets_id_fk" FOREIGN KEY ("audio_us_asset_id") REFERENCES "public"."media_assets"("id") ON DELETE set null ON UPDATE no action;