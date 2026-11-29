-- The Dictionary page searches words by their beginning (ADR 0016): an index that serves "starts with" in any
-- collation (lower(word) LIKE 'disr%').
CREATE INDEX IF NOT EXISTS "dictionary_reference_prefix" ON "dictionary_reference" (lower("word") text_pattern_ops);
