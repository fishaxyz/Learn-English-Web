CREATE TABLE "sentence_analyses" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"site_id" uuid NOT NULL,
	"revision_id" uuid NOT NULL,
	"block_id" text NOT NULL,
	"start" integer NOT NULL,
	"end" integer NOT NULL,
	"source_text" text NOT NULL,
	"parts" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"clauses" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"unsure" boolean DEFAULT false NOT NULL,
	"status" text DEFAULT 'DRAFT' NOT NULL,
	"decided_by" uuid,
	"decided_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sentence_analyses_sentence" UNIQUE("revision_id","block_id","start"),
	CONSTRAINT "sentence_analyses_status" CHECK ("sentence_analyses"."status" in ('DRAFT', 'APPROVED')),
	CONSTRAINT "sentence_analyses_span" CHECK ("sentence_analyses"."start" >= 0 and "sentence_analyses"."end" > "sentence_analyses"."start")
);
--> statement-breakpoint
ALTER TABLE "sentence_analyses" ADD CONSTRAINT "sentence_analyses_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sentence_analyses" ADD CONSTRAINT "sentence_analyses_decided_by_users_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sentence_analyses" ADD CONSTRAINT "sentence_analyses_revision_fk" FOREIGN KEY ("revision_id","site_id") REFERENCES "public"."resource_revisions"("id","site_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "sentence_analyses_revision" ON "sentence_analyses" USING btree ("revision_id","status");