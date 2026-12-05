-- Deleting a lesson for good (ADR 0040). Published revisions and everything attached to them stay immutable,
-- with one narrow exception: a DELETE inside the transaction that deletes their whole resource. The API marks
-- that transaction with set_config('app.deleting_resource', <resource id>, true) (local to the transaction),
-- only after checking the lesson was archived first. Updates are never allowed, flag or not.
CREATE OR REPLACE FUNCTION deleting_resource() RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT coalesce(current_setting('app.deleting_resource', true), '') <> ''
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION guard_frozen_revision() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status IN ('PUBLISHED', 'SUPERSEDED') THEN
    IF TG_OP = 'DELETE' THEN
      IF TG_TABLE_NAME = 'resource_revisions' AND deleting_resource() THEN
        RETURN OLD;
      END IF;
      RAISE EXCEPTION 'published revision % is immutable', OLD.id USING ERRCODE = 'restrict_violation';
    END IF;
    IF NOT (
      OLD.status = 'PUBLISHED' AND NEW.status = 'SUPERSEDED'
      -- "search" is a generated column: not yet computed in a BEFORE trigger, so it's left out.
      AND (to_jsonb(NEW) - 'status' - 'updated_at' - 'search') = (to_jsonb(OLD) - 'status' - 'updated_at' - 'search')
    ) THEN
      RAISE EXCEPTION 'published revision % is immutable', OLD.id USING ERRCODE = 'restrict_violation';
    END IF;
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION guard_frozen_children() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  -- A lesson's parts go with it (only resource parts: a word sense's examples and glosses stay frozen).
  IF TG_OP = 'DELETE' AND deleting_resource()
     AND TG_TABLE_NAME NOT IN ('lexical_examples', 'lexical_pronunciations', 'lexical_glosses') THEN
    RETURN OLD;
  END IF;
  IF (TG_OP <> 'INSERT' AND row_is_frozen(TG_TABLE_NAME, to_jsonb(OLD)))
     OR (TG_OP <> 'DELETE' AND row_is_frozen(TG_TABLE_NAME, to_jsonb(NEW))) THEN
    RAISE EXCEPTION '% belongs to a published revision and is immutable', TG_TABLE_NAME
      USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$;
