CREATE TABLE "dictionary_reference" (
	"word" text NOT NULL,
	"pos" text NOT NULL,
	"ipa_uk" text,
	"ipa_us" text,
	"definition" text,
	"translations" jsonb DEFAULT '{}'::jsonb NOT NULL,
	CONSTRAINT "dictionary_reference_pk" PRIMARY KEY("word","pos"),
	CONSTRAINT "dictionary_reference_word" CHECK (length("dictionary_reference"."word") between 1 and 100)
);
--> statement-breakpoint
CREATE INDEX "dictionary_reference_lower_word" ON "dictionary_reference" USING btree (lower("word"));