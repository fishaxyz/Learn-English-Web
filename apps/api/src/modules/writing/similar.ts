/**
 * Is a new writing question a rewording of one the bank already has (ADR 0027)? Two measures must both be high:
 * - letter trigrams (like PostgreSQL's pg_trgm): "like travelling" / "enjoy travelling" share most of their letters;
 * - content words (small words left out, a final "s" dropped): "what is your favourite season" / "… film" share the
 *   frame but not the subject, so they're kept apart.
 * Calibrated on reviewed pairs (ADR 0027). It only flags, for an admin to judge, and nothing is dropped because of it:
 * it can't tell a synonym from a new topic, so "…enjoy most about cooking" / "…about travelling" is flagged just like
 * "like travelling" / "enjoy travelling".
 */

export const TRIGRAMS_AT_LEAST = 0.6;
export const WORDS_AT_LEAST = 0.5;

const SMALL = new Set(
  (
    "a an the do does did you your is are was were be to of in on at for and or it its what why how which who when " +
    "where would should could can will i me my we our they their this that these those about with as have has had there"
  ).split(" ")
);

const wordsOf = (text: string) => text.toLowerCase().match(/[a-z0-9']+/g) ?? [];

function trigrams(text: string): Set<string> {
  const out = new Set<string>();
  for (const word of wordsOf(text)) {
    const padded = `  ${word} `;
    for (let i = 0; i + 3 <= padded.length; i++) out.add(padded.slice(i, i + 3));
  }
  return out;
}

const contentWords = (text: string) =>
  new Set(wordsOf(text).flatMap((w) => (SMALL.has(w) ? [] : [w.replace(/s+$/, "")])));

function overlap(a: Set<string>, b: Set<string>): number {
  let shared = 0;
  for (const x of a) if (b.has(x)) shared++;
  const all = a.size + b.size - shared;
  return all ? shared / all : 0;
}

/** How close two questions are (their trigram overlap, 0 to 1), or null when they aren't close enough to flag. */
export function similarity(a: string, b: string): number | null {
  const letters = overlap(trigrams(a), trigrams(b));
  if (letters < TRIGRAMS_AT_LEAST || overlap(contentWords(a), contentWords(b)) < WORDS_AT_LEAST) return null;
  return Math.round(letters * 100) / 100;
}

/** The most similar of `others`, if any is close enough. */
export function mostSimilar<T extends { text: string }>(
  text: string,
  others: readonly T[]
): { match: T; similarity: number } | null {
  let best: { match: T; similarity: number } | null = null;
  for (const other of others) {
    const s = similarity(text, other.text);
    if (s !== null && (!best || s > best.similarity)) best = { match: other, similarity: s };
  }
  return best;
}
