CREATE TABLE "chunk_translations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"site_id" uuid NOT NULL,
	"revision_id" uuid NOT NULL,
	"locale" text NOT NULL,
	"block_id" text NOT NULL,
	"start" integer NOT NULL,
	"end" integer NOT NULL,
	"source_text" text NOT NULL,
	"chunks" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"status" text DEFAULT 'DRAFT' NOT NULL,
	"decided_by" uuid,
	"decided_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chunk_translations_sentence" UNIQUE("revision_id","locale","block_id","start"),
	CONSTRAINT "chunk_translations_status" CHECK ("chunk_translations"."status" in ('DRAFT', 'APPROVED')),
	CONSTRAINT "chunk_translations_locale" CHECK ("chunk_translations"."locale" in ('vi', 'fr', 'de')),
	CONSTRAINT "chunk_translations_span" CHECK ("chunk_translations"."start" >= 0 and "chunk_translations"."end" > "chunk_translations"."start")
);
--> statement-breakpoint
ALTER TABLE "chunk_translations" ADD CONSTRAINT "chunk_translations_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chunk_translations" ADD CONSTRAINT "chunk_translations_decided_by_users_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chunk_translations" ADD CONSTRAINT "chunk_translations_revision_fk" FOREIGN KEY ("revision_id","site_id") REFERENCES "public"."resource_revisions"("id","site_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "chunk_translations_revision" ON "chunk_translations" USING btree ("revision_id","locale","status");