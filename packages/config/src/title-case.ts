/**
 * A lesson title as learners see it: each main word starts with a capital ("THE VANISHING DARK" → "The Vanishing
 * Dark"), small words ("of", "the", "and"…) stay lower case unless first or last. Display only: the title is kept as
 * the editor wrote it.
 *
 * Words in capitals inside a mixed title ("IELTS Tips") are kept: they're likely acronyms. A title written all in
 * capitals can't tell, so it becomes ordinary title case. Hyphenated words get a capital per part ("Long-Term").
 */
const SMALL = new Set([
  "a",
  "an",
  "the",
  "and",
  "but",
  "or",
  "nor",
  "for",
  "so",
  "yet",
  "as",
  "at",
  "by",
  "in",
  "of",
  "off",
  "on",
  "per",
  "to",
  "up",
  "via",
  "vs",
  "from",
  "into",
  "with",
]);

const capital = (word: string) => word.charAt(0).toLocaleUpperCase("en") + word.slice(1);

export function titleCase(title: string): string {
  const letters = title.replace(/[^\p{L}]/gu, "");
  const shouting = letters.length > 1 && letters === letters.toLocaleUpperCase("en");
  const words = title.split(/(\s+)/);
  const real = words.map((w, i) => (/\S/.test(w) ? i : -1)).filter((i) => i >= 0);
  const first = real[0];
  const last = real.at(-1);
  return words
    .map((word, i) => {
      if (!/\p{L}/u.test(word)) return word;
      // An acronym in a mixed title, or a word the editor cased on purpose ("iPhone", "McDonald's").
      if (!shouting && (word === word.toLocaleUpperCase("en") || /\p{Ll}\p{Lu}/u.test(word))) return word;
      const lower = word.toLocaleLowerCase("en");
      const bare = lower.replace(/^[^\p{L}]+|[^\p{L}]+$/gu, "");
      if (SMALL.has(bare) && i !== first && i !== last) return lower;
      // Capitalise the first letter of each hyphenated part, after any opening quote or bracket.
      return lower
        .split("-")
        .map((part) => part.replace(/\p{L}/u, (c) => capital(c)))
        .join("-");
    })
    .join("");
}
