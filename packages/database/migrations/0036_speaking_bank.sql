CREATE TABLE "speaking_questions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"site_id" uuid NOT NULL,
	"level" "cefr_level" NOT NULL,
	"part" integer NOT NULL,
	"text" text NOT NULL,
	"normalized" text NOT NULL,
	"prompts" text[] DEFAULT ARRAY[]::text[] NOT NULL,
	"topic" text,
	"status" text DEFAULT 'DRAFT' NOT NULL,
	"samples" jsonb,
	"samples_status" text,
	"auto" jsonb,
	"created_by" uuid,
	"decided_by" uuid,
	"decided_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "speaking_questions_id_site" UNIQUE("id","site_id"),
	CONSTRAINT "speaking_questions_text" UNIQUE("site_id","level","part","normalized"),
	CONSTRAINT "speaking_questions_status" CHECK ("speaking_questions"."status" in ('DRAFT', 'APPROVED', 'ARCHIVED')),
	CONSTRAINT "speaking_questions_level" CHECK ("speaking_questions"."level" in ('A2', 'B1', 'B2', 'C1')),
	CONSTRAINT "speaking_questions_part" CHECK ("speaking_questions"."part" in (1, 2, 3)),
	CONSTRAINT "speaking_questions_text_length" CHECK (length("speaking_questions"."text") between 1 and 300),
	CONSTRAINT "speaking_questions_prompts" CHECK (cardinality("speaking_questions"."prompts") <= 5),
	CONSTRAINT "speaking_questions_samples_status" CHECK ("speaking_questions"."samples_status" is null or "speaking_questions"."samples_status" in ('DRAFT', 'APPROVED'))
);
--> statement-breakpoint
ALTER TABLE "speaking_questions" ADD CONSTRAINT "speaking_questions_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "speaking_questions" ADD CONSTRAINT "speaking_questions_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "speaking_questions" ADD CONSTRAINT "speaking_questions_decided_by_users_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "speaking_questions_pick" ON "speaking_questions" USING btree ("site_id","level","part","status");