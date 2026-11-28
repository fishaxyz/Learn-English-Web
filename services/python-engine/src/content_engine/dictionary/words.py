"""A lesson's words for the Quick dictionary: each content word, its base form and part of speech in its sentence."""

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
