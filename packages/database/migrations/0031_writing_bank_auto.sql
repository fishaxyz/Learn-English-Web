ALTER TABLE "writing_questions" ADD COLUMN "auto" jsonb;--> statement-breakpoint
ALTER TABLE "writing_questions" ADD COLUMN "similar_to_id" uuid;--> statement-breakpoint
ALTER TABLE "writing_questions" ADD COLUMN "similarity" real;--> statement-breakpoint
ALTER TABLE "writing_questions" ADD CONSTRAINT "writing_questions_similar_to_id_writing_questions_id_fk" FOREIGN KEY ("similar_to_id") REFERENCES "public"."writing_questions"("id") ON DELETE set null ON UPDATE no action;