-- Reading topics (ADR 0030): the 20 topic areas of academic reading passages, grouped as natural science, social
-- science and history (the group is the description). The three starter topics go: drafts that used them move to the
-- nearest new topic (daily life and travel → Society & Culture, work → Business & Economics). Published revisions are
-- immutable, so a starter topic one of them still uses stays until that lesson is published again.
INSERT INTO "topics" ("site_id", "slug", "name", "description")
SELECT s."id", v."slug", v."name", v."description"
FROM "sites" s
CROSS JOIN (VALUES
  ('animal-behaviour', 'Animal Behaviour', 'Natural science'),
  ('biology-evolution', 'Biology & Evolution', 'Natural science'),
  ('environment-ecology', 'Environment & Ecology', 'Natural science'),
  ('climate-weather', 'Climate & Weather', 'Natural science'),
  ('earth-science-geology', 'Earth Science & Geology', 'Natural science'),
  ('marine-science', 'Marine Science', 'Natural science'),
  ('astronomy-space', 'Astronomy & Space', 'Natural science'),
  ('health-medicine', 'Health & Medicine', 'Natural science'),
  ('materials-technology', 'Materials & Technology', 'Natural science'),
  ('energy', 'Energy', 'Natural science'),
  ('psychology', 'Psychology', 'Social science'),
  ('linguistics-language', 'Linguistics & Language', 'Social science'),
  ('education', 'Education', 'Social science'),
  ('business-economics', 'Business & Economics', 'Social science'),
  ('urban-planning-architecture', 'Urban Planning & Architecture', 'Social science'),
  ('agriculture-food', 'Agriculture & Food', 'Social science'),
  ('society-culture', 'Society & Culture', 'Social science'),
  ('history-of-inventions', 'History of Inventions', 'History'),
  ('archaeology', 'Archaeology', 'History'),
  ('art-cultural-history', 'Art & Cultural History', 'History')
) AS v("slug", "name", "description")
ON CONFLICT ("site_id", "slug") DO UPDATE SET "name" = EXCLUDED."name", "description" = EXCLUDED."description";
--> statement-breakpoint
INSERT INTO "revision_topics" ("site_id", "revision_id", "topic_id")
SELECT DISTINCT rt."site_id", rt."revision_id", n."id"
FROM "revision_topics" rt
JOIN "topics" o ON o."id" = rt."topic_id"
JOIN "topics" n ON n."site_id" = o."site_id"
  AND n."slug" = CASE o."slug" WHEN 'work' THEN 'business-economics' ELSE 'society-culture' END
WHERE o."slug" IN ('daily-life', 'travel', 'work') AND NOT is_frozen_resource_revision(rt."revision_id")
ON CONFLICT DO NOTHING;
--> statement-breakpoint
DELETE FROM "revision_topics" rt USING "topics" o
WHERE o."id" = rt."topic_id" AND o."slug" IN ('daily-life', 'travel', 'work')
  AND NOT is_frozen_resource_revision(rt."revision_id");
--> statement-breakpoint
DELETE FROM "topics" t WHERE t."slug" IN ('daily-life', 'travel', 'work')
  AND NOT EXISTS (SELECT 1 FROM "revision_topics" rt WHERE rt."topic_id" = t."id");
