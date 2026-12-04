/**
 * Where a lesson's lexical items are in its text (ADR 0031): the dashboard highlights them in the script editor, the
 * website in the learner's article, and the API checks the AI's suggestions with it. Plain TypeScript, no DOM.
 *
 * An item is written the way vocabulary sheets write it, so it's read as a pattern:
 * - each word also matches its usual forms: "disrupt" finds "disrupted", "be vulnerable to" finds "are vulnerable
 *   to", "draw firm conclusions" finds "drew firm conclusions";
 * - placeholders stand for any few words: "separate A from B", "As + sb + puts it", "makes sth worth V-ing";
 * - "one's" is any possessive, "a cycle/routine" either word.
 * Its fixed parts are highlighted, each on its own ("As Professor Lee puts it": "As" and "puts it").
 */

/** `overlaps`: a long item (a paraphrase) that may cover others, so "by no means" still shows inside it. */
export type MatchItem = { id: string; text: string; overlaps?: boolean };
/** A highlighted piece: offsets in the block's text, in UTF-16 units (String indexes). */
export type LexicalSpan = { id: string; start: number; end: number; overlaps?: boolean };

const GAP = Symbol("gap");
type Token = string | typeof GAP;

/** Never inflected (short, grammar words). */
const FIXED = new Set(
  "a an the and or but nor so yet of to in on at by for from with into onto upon about over under than then as if it its that this these those there their very only more most less least far well not no too much many any some each every own same such".split(
    " "
  )
);

const IRREGULAR: Record<string, string[]> = {
  be: ["be", "is", "are", "am", "was", "were", "been", "being"],
  have: ["have", "has", "had", "having"],
  do: ["do", "does", "did", "done", "doing"],
  go: ["go", "goes", "went", "gone", "going"],
  bear: ["bear", "bears", "bore", "borne", "born", "bearing"],
  become: ["become", "becomes", "became", "becoming"],
  begin: ["begin", "begins", "began", "begun", "beginning"],
  break: ["break", "breaks", "broke", "broken", "breaking"],
  bring: ["bring", "brings", "brought", "bringing"],
  build: ["build", "builds", "built", "building"],
  buy: ["buy", "buys", "bought", "buying"],
  catch: ["catch", "catches", "caught", "catching"],
  choose: ["choose", "chooses", "chose", "chosen", "choosing"],
  come: ["come", "comes", "came", "coming"],
  draw: ["draw", "draws", "drew", "drawn", "drawing"],
  drive: ["drive", "drives", "drove", "driven", "driving"],
  eat: ["eat", "eats", "ate", "eaten", "eating"],
  fall: ["fall", "falls", "fell", "fallen", "falling"],
  feel: ["feel", "feels", "felt", "feeling"],
  fight: ["fight", "fights", "fought", "fighting"],
  find: ["find", "finds", "found", "finding"],
  fly: ["fly", "flies", "flew", "flown", "flying"],
  forget: ["forget", "forgets", "forgot", "forgotten", "forgetting"],
  get: ["get", "gets", "got", "gotten", "getting"],
  give: ["give", "gives", "gave", "given", "giving"],
  grow: ["grow", "grows", "grew", "grown", "growing"],
  hold: ["hold", "holds", "held", "holding"],
  keep: ["keep", "keeps", "kept", "keeping"],
  know: ["know", "knows", "knew", "known", "knowing"],
  lay: ["lay", "lays", "laid", "laying"],
  lead: ["lead", "leads", "led", "leading"],
  leave: ["leave", "leaves", "left", "leaving"],
  lie: ["lie", "lies", "lay", "lain", "lying"],
  lose: ["lose", "loses", "lost", "losing"],
  make: ["make", "makes", "made", "making"],
  mean: ["mean", "means", "meant", "meaning"],
  meet: ["meet", "meets", "met", "meeting"],
  pay: ["pay", "pays", "paid", "paying"],
  put: ["put", "puts", "putting"],
  run: ["run", "runs", "ran", "running"],
  say: ["say", "says", "said", "saying"],
  see: ["see", "sees", "saw", "seen", "seeing"],
  seek: ["seek", "seeks", "sought", "seeking"],
  sell: ["sell", "sells", "sold", "selling"],
  send: ["send", "sends", "sent", "sending"],
  set: ["set", "sets", "setting"],
  shake: ["shake", "shakes", "shook", "shaken", "shaking"],
  shed: ["shed", "sheds", "shedding"],
  show: ["show", "shows", "showed", "shown", "showing"],
  sink: ["sink", "sinks", "sank", "sunk", "sinking"],
  speak: ["speak", "speaks", "spoke", "spoken", "speaking"],
  spend: ["spend", "spends", "spent", "spending"],
  spread: ["spread", "spreads", "spreading"],
  stand: ["stand", "stands", "stood", "standing"],
  strike: ["strike", "strikes", "struck", "striking"],
  take: ["take", "takes", "took", "taken", "taking"],
  teach: ["teach", "teaches", "taught", "teaching"],
  tell: ["tell", "tells", "told", "telling"],
  think: ["think", "thinks", "thought", "thinking"],
  throw: ["throw", "throws", "threw", "thrown", "throwing"],
  understand: ["understand", "understands", "understood", "understanding"],
  wear: ["wear", "wears", "wore", "worn", "wearing"],
  win: ["win", "wins", "won", "winning"],
  write: ["write", "writes", "wrote", "written", "writing"],
};

const POSSESSIVE = "(?:my|your|his|her|its|our|their|one's|someone's|somebody's)";
const REFLEXIVE = "(?:myself|yourself|himself|herself|itself|ourselves|yourselves|themselves|oneself)";

/** Words that stand for "some words here" in a sheet's pattern. */
const PLACEHOLDERS = new Set(
  "sb sth smb smth sw someone somebody something somewhere clause ving v-ing to-v to-inf inf noun verb adj adv np vp s+v ... … etc".split(
    " "
  )
);
const isPlaceholder = (word: string, index: number) => {
  const plain = word.replace(/[,'".:;!?()]/g, "");
  if (!plain || plain === "..." || plain === "…") return true;
  if (PLACEHOLDERS.has(plain.toLowerCase())) return true;
  if (/^(?:sb|sth|someone|somebody|something)'s$/i.test(plain)) return true;
  // "noun/adj": every choice a placeholder.
  if (plain.includes("/") && plain.split("/").every((p) => PLACEHOLDERS.has(p.toLowerCase()))) return true;
  // A capital letter on its own ("A", "B", "S", "V3", "V-ing"), but "A" first is the article and "I" is "I".
  if (/^[A-Z](?:\d|-?ing)?$/.test(plain)) return !(plain === "I" || (plain === "A" && index === 0));
  return false;
};

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const VOWEL = /[aeiou]/;

/** One word and its usual forms, as a regular expression. */
function wordPattern(word: string): string {
  const w = word.toLowerCase();
  if (w === "one's") return POSSESSIVE;
  if (w === "oneself") return REFLEXIVE;
  if (w.includes("/")) {
    const parts = w.split("/").filter(Boolean);
    return parts.length > 1 ? `(?:${parts.map(wordPattern).join("|")})` : wordPattern(parts[0] ?? w);
  }
  const irregular = IRREGULAR[w];
  if (irregular) return `(?:${irregular.join("|")})`;
  // Hyphenated or with digits/apostrophes: as written ("far-reaching" also as "far reaching").
  if (/[^a-z]/.test(w)) return escape(w).replace(/\\?-/g, "[-\\s]?");
  if (FIXED.has(w) || w.length < 3) return escape(w);
  if (w.endsWith("ie")) return `${w.slice(0, -2)}(?:ie|ies|ied|ying)`;
  if (w.endsWith("ee")) return `${w}(?:s|d|ing)?`;
  if (w.endsWith("e")) return `${w.slice(0, -1)}(?:e|es|ed|ing|er|ers)`;
  if (/[^aeiou]y$/.test(w)) return `${w.slice(0, -1)}(?:y|ies|ied|ying|ier|iest)`;
  const last = w.slice(-1);
  // "stop" → "stopped": a short word ending consonant-vowel-consonant doubles its last letter.
  const doubled =
    !VOWEL.test(last) && !/[wxy]/.test(last) && VOWEL.test(w.slice(-2, -1)) ? `|${last}(?:ed|ing|er)` : "";
  return `${w}(?:s|es|ed|ing|er|ers|est${doubled})?`;
}

/** An item's words and gaps, as the sheet writes it. */
function tokens(text: string): Token[] {
  const clean = text
    .replace(/[‘’ʼ]/g, "'")
    .replace(/[“”"]/g, " ")
    .replace(/\([^)]*\)/g, " ")
    .replace(/\s+\+\s+|\s*\+\s*/g, " + ");
  const out: Token[] = [];
  clean
    .split(/\s+/)
    .filter(Boolean)
    .forEach((raw, i) => {
      if (raw === "+") return out.push(GAP);
      if (isPlaceholder(raw, i)) return out.push(GAP);
      const word = raw.replace(/^['(]+|[,.;:!?)']+$/g, "");
      if (word) out.push(word);
    });
  // Gaps at either end say nothing; two in a row are one.
  const tidy = out.filter((t, i) => !(t === GAP && out[i - 1] === GAP));
  while (tidy[0] === GAP) tidy.shift();
  while (tidy.at(-1) === GAP) tidy.pop();
  return tidy;
}

const SEP = "[\\s\\-–—,;:'\"“”‘’]+";
/** Some words in between, within the sentence ("It is one thing to …; it is quite another to …"). */
const BETWEEN = "[^.!?]{1,80}?";
const NOT_LETTER_BEFORE = "(?<![\\p{L}\\p{N}])";
const NOT_LETTER_AFTER = "(?![\\p{L}\\p{N}])";

/** The item as a regular expression with one group per fixed part, or null when it has no words to find. */
export function lexicalPattern(text: string): RegExp | null {
  const runs: string[][] = [[]];
  for (const t of tokens(text)) {
    if (t === GAP) runs.push([]);
    else runs.at(-1)?.push(t);
  }
  const parts = runs.filter((r) => r.length);
  if (!parts.length || !parts.some((r) => r.some((w) => /\p{L}/u.test(w)))) return null;
  const source = parts
    .map((r) => `(${NOT_LETTER_BEFORE}${r.map(wordPattern).join(SEP)}${NOT_LETTER_AFTER})`)
    .join(`${BETWEEN}`);
  try {
    return new RegExp(source, "giud");
  } catch {
    return null;
  }
}

/** The fixed parts of the item's first match in `text` at or after `from`, or null. */
function matchIn(pattern: RegExp, text: string, from: number): { start: number; end: number }[] | null {
  pattern.lastIndex = from;
  const m = pattern.exec(text);
  if (!m?.indices) return null;
  return m.indices
    .slice(1)
    .filter((r): r is [number, number] => !!r && r[1] > r[0])
    .map(([start, end]) => ({ start, end }));
}

/** Text compared without curly quotes (same length, so offsets don't move). */
const straight = (s: string) => s.replace(/[‘’ʼ]/g, "'");

/**
 * Each item's first place in the text, block by block. Longer items go first and pieces don't overlap, so "the tip
 * of the iceberg" wins over "iceberg"; only `overlaps` items (paraphrases) may cover others. Items not found are
 * left out.
 */
export function findLexicalSpans(
  blocks: readonly { blockId: string; text: string }[],
  items: readonly MatchItem[]
): Map<string, LexicalSpan[]> {
  const out = new Map<string, LexicalSpan[]>();
  const texts = blocks.map((b) => ({ ...b, text: straight(b.text) }));
  const ordered = [...items].sort((a, b) => b.text.length - a.text.length);
  for (const item of ordered) {
    const pattern = lexicalPattern(item.text);
    if (!pattern) continue;
    found: for (const block of texts) {
      const taken = out.get(block.blockId) ?? [];
      let from = 0;
      while (from < block.text.length) {
        const pieces = matchIn(pattern, block.text, from);
        if (!pieces?.length) break;
        const clash =
          !item.overlaps && pieces.some((p) => taken.some((t) => !t.overlaps && p.start < t.end && t.start < p.end));
        if (!clash) {
          const added = pieces.map((p) => ({ id: item.id, ...p, ...(item.overlaps ? { overlaps: true } : {}) }));
          out.set(block.blockId, [...taken, ...added]);
          break found;
        }
        from = (pieces[0]?.start ?? from) + 1;
      }
    }
  }
  for (const spans of out.values()) spans.sort((a, b) => a.start - b.start);
  return out;
}

/** Whether the item is anywhere in the text (for checking the AI's suggestions). */
export function isInText(itemText: string, blocks: readonly { blockId: string; text: string }[]): boolean {
  return findLexicalSpans(blocks, [{ id: "x", text: itemText }]).size > 0;
}

/** A UTF-16 offset in `text` as a Unicode code point offset (how the API and the website count). */
export const codePointOffset = (text: string, unit: number) => [...text.slice(0, unit)].length;
