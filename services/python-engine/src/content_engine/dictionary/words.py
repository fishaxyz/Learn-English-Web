"""
A lesson's words for the Quick dictionary: each content word, its base form and part of speech in its sentence; and
the phrases its words may make together ("relied on", "took it away", "in terms of"), for the API to keep the ones
the dictionary knows.
"""

from typing import Any

from ..vocab.nlp import _nlp

# Content words only: small words (the, of, it, is...) and names get no card.
POS = {"NOUN": "noun", "VERB": "verb", "ADJ": "adj", "ADV": "adv"}

# How a written form relates to its base form, from its fine-grained tag (Penn Treebank).
FORMS = {
    "VBD": "past tense of",
    "VBN": "past participle of",
    "VBG": "-ing form of",
    "VBZ": "third-person singular of",
    "NNS": "plural of",
    "JJR": "comparative of",
    "RBR": "comparative of",
    "JJS": "superlative of",
    "RBS": "superlative of",
}


def lesson_words(blocks: list[dict[str, str]]) -> list[dict[str, Any]]:
    """
    Every content word: where it is (code points into its block, as the API counts them), the word as written, its
    base form, its part of speech in the sentence, and how the written form relates to the base ("past tense of").
    """
    out: list[dict[str, Any]] = []
    for block in blocks:
        text = block["text"]
        for tok in _nlp()(text):
            pos = POS.get(tok.pos_)
            if pos is None or not tok.is_alpha or tok.is_stop or len(tok.text) < 2:
                continue
            surface = tok.text
            lemma = tok.lemma_.lower() or surface.lower()
            form = FORMS.get(tok.tag_) if lemma != surface.lower() else None
            out.append(
                {
                    "blockId": block["blockId"],
                    "start": tok.idx,
                    "end": tok.idx + len(surface),
                    "surface": surface,
                    "lemma": lemma,
                    "pos": pos,
                    "form": form,
                }
            )
    return out


# Words a verb's particle or preposition may sit after it ("took it away", "turned the lights off").
MAX_GAP = 3
# The longest run of words looked up as a fixed expression ("at the end of" is four; "look forward to" three).
MAX_RUN = 4


def _parts(tokens: list[Any]) -> list[dict[str, int]]:
    """Where a phrase's words are: next-door words join into one part ("relied on"); a split phrase has several."""
    parts: list[dict[str, int]] = []
    last = None
    for tok in sorted(tokens, key=lambda t: t.i):
        end = tok.idx + len(tok.text)
        if parts and last is not None and tok.i == last + 1:
            parts[-1]["end"] = end
        else:
            parts.append({"start": tok.idx, "end": end})
        last = tok.i
    return parts


def _form(tok: Any) -> str | None:
    return FORMS.get(tok.tag_) if tok.lemma_.lower() != tok.lower_ else None


def lesson_phrases(blocks: list[dict[str, str]]) -> list[dict[str, Any]]:
    """
    Phrases the lesson's words may make, each a candidate the API looks up in the dictionary: a verb with its
    particle or preposition, found from the sentence's grammar even when split ("took it away" → take away), and runs
    of two to four words as written (or with the first verb in its base form: "paying attention" → pay attention).
    `pos` is "verb" for the grammar's verb phrases and "any" for runs. Parts are code points into the block.
    """
    return [p for block in blocks for p in _block_phrases(block["blockId"], block["text"])]


def _block_phrases(block_id: str, text: str) -> list[dict[str, Any]]:
    out: list[dict[str, Any]] = []
    seen: set[tuple[str, int, int]] = set()

    def add(tokens: list[Any], lemma: str, pos: str, form: str | None) -> None:
        parts = _parts(tokens)
        key = (lemma, parts[0]["start"], parts[-1]["end"])
        if key in seen:
            return
        seen.add(key)
        surface = " … ".join(text[p["start"] : p["end"]] for p in parts)
        out.append({"blockId": block_id, "parts": parts, "surface": surface, "lemma": lemma, "pos": pos, "form": form})

    for sent in _nlp()(text).sents:
        toks = list(sent)
        for tok in toks:
            if tok.pos_ != "VERB":
                continue
            near = [c for c in tok.children if c.is_alpha and 0 < c.i - tok.i <= MAX_GAP + 1]
            particles = [c for c in near if c.dep_ == "prt" or (c.dep_ == "advmod" and c.tag_ in ("RP", "RB"))]
            preps = [c for c in near if c.dep_ == "prep"]
            combos = [[p] for p in particles] + [[q] for q in preps]
            combos += [[p, q] for p in particles for q in preps if q.i > p.i]
            # "look forward to", "come up with": the preposition may hang on the particle or adverb.
            for c in near:
                if c.dep_ in ("prt", "advmod"):
                    combos += [[c, q] for q in c.children if q.dep_ == "prep" and q.i == c.i + 1]
            for combo in combos:
                lemma = " ".join([tok.lemma_.lower(), *(c.lower_ for c in combo)])
                add([tok, *combo], lemma, "verb", _form(tok))
        for i in range(len(toks)):
            for n in range(2, MAX_RUN + 1):
                run = toks[i : i + n]
                if len(run) < n or not run[-1].is_alpha or not run[0].is_alpha:
                    break
                # Words written one space apart, in a single sentence (no punctuation between them).
                if run[-1].idx != run[-2].idx + len(run[-2].text) + 1:
                    break
                rest = [t.lower_ for t in run[1:]]
                add(run, " ".join([run[0].lower_, *rest]), "any", None)
                if run[0].pos_ == "VERB" and _form(run[0]):
                    add(run, " ".join([run[0].lemma_.lower(), *rest]), "any", _form(run[0]))
    return out
