const SHORT: Record<string, string> = {
  noun: "n",
  verb: "v",
  adj: "adj",
  adv: "adv",
  prep: "prep",
  conj: "conj",
  pron: "pron",
  det: "det",
  intj: "interj",
  num: "num",
  particle: "particle",
};

/** A word's part of speech as a card shows it: "v", "n"…; a phrase (ADR 0018) is a "phrasal v" or a "phrase". */
export function posLabel(word: string, pos: string) {
  if (word.includes(" ")) return pos === "verb" ? "phrasal v" : "phrase";
  return SHORT[pos] ?? pos;
}
