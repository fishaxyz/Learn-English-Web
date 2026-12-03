CREATE TABLE "writing_question_hints" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"site_id" uuid NOT NULL,
	"question_id" uuid NOT NULL,
	"locale" text NOT NULL,
	"hints" jsonb NOT NULL,
	"status" text DEFAULT 'DRAFT' NOT NULL,
	"decided_by" uuid,
	"decided_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "writing_question_hints_language" UNIQUE("question_id","locale"),
	CONSTRAINT "writing_question_hints_status" CHECK ("writing_question_hints"."status" in ('DRAFT', 'APPROVED')),
	CONSTRAINT "writing_question_hints_locale" CHECK ("writing_question_hints"."locale" in ('vi', 'fr', 'de'))
);
--> statement-breakpoint
CREATE TABLE "writing_questions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"site_id" uuid NOT NULL,
	"level" "cefr_level" NOT NULL,
	"text" text NOT NULL,
	"normalized" text NOT NULL,
	"topic" text,
	"status" text DEFAULT 'DRAFT' NOT NULL,
	"samples" jsonb,
	"samples_status" text,
	"created_by" uuid,
	"decided_by" uuid,
	"decided_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "writing_questions_id_site" UNIQUE("id","site_id"),
	CONSTRAINT "writing_questions_text" UNIQUE("site_id","level","normalized"),
	CONSTRAINT "writing_questions_status" CHECK ("writing_questions"."status" in ('DRAFT', 'APPROVED', 'ARCHIVED')),
	CONSTRAINT "writing_questions_level" CHECK ("writing_questions"."level" in ('A2', 'B1', 'B2', 'C1')),
	CONSTRAINT "writing_questions_text_length" CHECK (length("writing_questions"."text") between 1 and 300),
	CONSTRAINT "writing_questions_samples_status" CHECK ("writing_questions"."samples_status" is null or "writing_questions"."samples_status" in ('DRAFT', 'APPROVED'))
);
--> statement-breakpoint
ALTER TABLE "writing_question_hints" ADD CONSTRAINT "writing_question_hints_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "writing_question_hints" ADD CONSTRAINT "writing_question_hints_decided_by_users_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "writing_question_hints" ADD CONSTRAINT "writing_question_hints_question_fk" FOREIGN KEY ("question_id","site_id") REFERENCES "public"."writing_questions"("id","site_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "writing_questions" ADD CONSTRAINT "writing_questions_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "writing_questions" ADD CONSTRAINT "writing_questions_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "writing_questions" ADD CONSTRAINT "writing_questions_decided_by_users_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "writing_questions_pick" ON "writing_questions" USING btree ("site_id","level","status");