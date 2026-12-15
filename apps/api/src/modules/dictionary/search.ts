import { schema, type Database } from "@english/database";
import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";

/**
 * The Dictionary page (ADR 0016): a whole English dictionary (the reference data, from Wiktionary) to look words up
 * in. Words that are in the site's Quick dictionary (ADR 0014) come with the site's version (an editor's corrections,
 * its UK and US sounds) and the lessons that use them; `ours` lists only those.
 */
const { dictionaryReference: reference, dictionaryEntries: entries } = schema;
type DictionaryTranslation = (typeof entries.$inferSelect)["translations"][string];
const MAX_FIRST = 50;

/**
 * Base forms a typed word may come from ("disrupted" → disrupt, "studies" → study), tried as exact matches. For a
 * phrase, its first word's ("relied on" → rely on).
 */
export function baseForms(word: string): string[] {
  const [head = "", ...rest] = word.toLowerCase().split(/\s+/);
  if (rest.length) return baseForms(head).map((b) => [b, ...rest].join(" "));
  const w = head;
  const out = new Set<string>();
  const add = (s: string) => s.length > 1 && s !== w && out.add(s);
  if (w.endsWith("ies") || w.endsWith("ied")) add(`${w.slice(0, -3)}y`);
  if (w.endsWith("ing")) {
    const stem = w.slice(0, -3);
    add(stem);
    add(`${stem}e`);
    if (/(.)\1$/.test(stem)) add(stem.slice(0, -1)); // running → run
  }
  if (w.endsWith("ed")) {
    add(w.slice(0, -2));
    add(w.slice(0, -1)); // disrupted → disrupt, used → use
    if (/(.)\1ed$/.test(w)) add(w.slice(0, -3)); // stopped → stop
  }
  if (w.endsWith("es")) add(w.slice(0, -2));
  if (w.endsWith("s")) add(w.slice(0, -1));
  if (w.endsWith("er")) add(w.slice(0, -2));
  if (w.endsWith("est")) add(w.slice(0, -3));
  return [...out];
}

type Row = {
  word: string;
  pos: string;
  ipaUk: string | null;
  ipaUs: string | null;
  definition: string | null;
  translations: Record<string, DictionaryTranslation>;
};

const fromReference = (r: typeof reference.$inferSelect): Row => ({
  word: r.word,
  pos: r.pos,
  ipaUk: r.ipaUk,
  ipaUs: r.ipaUs,
  definition: r.definition,
  translations: Object.fromEntries(
    Object.entries(r.translations).map(([lang, list]) => [
      lang,
      { text: list.join(", "), source: "wiktionary" as const },
    ])
  ),
});

/** Up to `first` words that start with `query` (an exact match and its base forms first). */
export async function searchDictionary(
  db: Database,
  siteId: string,
  query: string,
  options: { ours?: boolean; first?: number } = {}
) {
  const q = query.trim().toLowerCase().replace(/\s+/g, " ").slice(0, 60);
  if (!/\p{L}/u.test(q)) return [];
  const first = Math.min(Math.max(options.first ?? 30, 1), MAX_FIRST);
  const pattern = `${q.replace(/[%_\\]/g, (c) => `\\${c}`)}%`;
  const exact = [q, ...baseForms(q)];
  const rank = (word: string) => {
    const at = exact.indexOf(word.toLowerCase());
    return at < 0 ? exact.length : at;
  };
  const order = (a: Row, b: Row) =>
    rank(a.word) - rank(b.word) || a.word.length - b.word.length || a.word.localeCompare(b.word);

  let rows: Row[];
  if (options.ours) {
    rows = (
      await db
        .select()
        .from(entries)
        .where(
          and(
            eq(entries.siteId, siteId),
            sql`(lower(${entries.word}) like ${pattern} or lower(${entries.word}) in ${exact})`
          )
        )
        .orderBy(asc(entries.word))
        .limit(200)
    ).map((e) => ({ ...e }));
  } else {
    const [matches, forms] = await Promise.all([
      db
        .select()
        .from(reference)
        .where(sql`lower(${reference.word}) like ${pattern}`)
        .orderBy(sql`length(${reference.word})`, asc(reference.word))
        .limit(first * 2),
      db
        .select()
        .from(reference)
        .where(sql`lower(${reference.word}) in ${exact}`),
    ]);
    const seen = new Set<string>();
    rows = [...forms, ...matches]
      .filter((r) => !seen.has(`${r.word}|${r.pos}`) && seen.add(`${r.word}|${r.pos}`))
      .map(fromReference);
  }
  rows = rows.sort(order).slice(0, first);

  // The site's own version of each word (corrections, sounds), and the lessons that use it.
  const site = rows.length
    ? await db
        .select()
        .from(entries)
        .where(
          and(
            eq(entries.siteId, siteId),
            inArray(
              entries.word,
              rows.map((r) => r.word)
            )
          )
        )
    : [];
  const bySite = new Map(site.map((e) => [`${e.word}|${e.pos}`, e]));
  const lessons = await lessonsUsing(
    db,
    site.map((e) => e.id)
  );
  return rows.map((r) => {
    const own = bySite.get(`${r.word}|${r.pos}`);
    return {
      ...r,
      ...(own
        ? {
            ipaUk: own.ipaUk,
            ipaUs: own.ipaUs,
            definition: own.definition,
            translations: { ...r.translations, ...own.translations },
          }
        : {}),
      audioUkAssetId: own?.audioUkAssetId ?? null,
      audioUsAssetId: own?.audioUsAssetId ?? null,
      lessons: own ? (lessons.get(own.id) ?? []) : [],
      details: own?.details ?? null,
    };
  });
}

/** For each entry, up to 3 published lessons (not archived) that use it. */
async function lessonsUsing(db: Database, entryIds: string[]) {
  const out = new Map<string, { title: string; slug: string }[]>();
  if (!entryIds.length) return out;
  const rows = await db
    .selectDistinct({
      entryId: schema.revisionWords.entryId,
      title: schema.resourceRevisions.title,
      slug: schema.resourceLocalizations.slug,
    })
    .from(schema.revisionWords)
    .innerJoin(
      schema.resourceLocalizations,
      eq(schema.resourceLocalizations.publishedRevisionId, schema.revisionWords.revisionId)
    )
    .innerJoin(schema.resourceRevisions, eq(schema.resourceRevisions.id, schema.revisionWords.revisionId))
    .innerJoin(schema.resources, eq(schema.resources.id, schema.resourceLocalizations.resourceId))
    .where(and(inArray(schema.revisionWords.entryId, entryIds), isNull(schema.resources.archivedAt)))
    .orderBy(asc(schema.resourceRevisions.title));
  for (const r of rows) {
    const list = out.get(r.entryId) ?? [];
    if (list.length < 3) list.push({ title: r.title, slug: r.slug });
    out.set(r.entryId, list);
  }
  return out;
}
