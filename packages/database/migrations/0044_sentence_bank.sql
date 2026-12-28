CREATE TABLE "sentence_prompts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"site_id" uuid NOT NULL,
	"level" "cefr_level" NOT NULL,
	"topic" text NOT NULL,
	"prompt" text NOT NULL,
	"normalized" text NOT NULL,
	"answer" text NOT NULL,
	"status" text DEFAULT 'DRAFT' NOT NULL,
	"created_by" uuid,
	"decided_by" uuid,
	"decided_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sentence_prompts_text" UNIQUE("site_id","level","normalized"),
	CONSTRAINT "sentence_prompts_status" CHECK ("sentence_prompts"."status" in ('DRAFT', 'APPROVED', 'ARCHIVED')),
	CONSTRAINT "sentence_prompts_topic" CHECK ("sentence_prompts"."topic" in ('daily-life', 'work', 'travel', 'food', 'study', 'health', 'shopping')),
	CONSTRAINT "sentence_prompts_prompt_length" CHECK (length("sentence_prompts"."prompt") between 1 and 200),
	CONSTRAINT "sentence_prompts_answer_length" CHECK (length("sentence_prompts"."answer") between 1 and 400)
);
--> statement-breakpoint
ALTER TABLE "sentence_prompts" ADD CONSTRAINT "sentence_prompts_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sentence_prompts" ADD CONSTRAINT "sentence_prompts_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sentence_prompts" ADD CONSTRAINT "sentence_prompts_decided_by_users_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "sentence_prompts_pick" ON "sentence_prompts" USING btree ("site_id","level","topic","status");