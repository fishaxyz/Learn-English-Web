-- A speaking question's sample answers become a list of sets (ADR 0042, update): one set kept so far becomes a list
-- of one.
UPDATE "speaking_questions" SET "samples" = jsonb_build_array("samples") WHERE jsonb_typeof("samples") = 'object';
