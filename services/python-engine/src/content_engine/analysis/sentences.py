"""
Analysis Mode drafts (ADR 0019): each sentence's parts (Subject, Verb, Object, Complement, Adverbial) and its
subordinate clauses (relative, adverbial, noun), from spaCy's grammar. A draft for an editor to check: the small model
gets Subjects and Verbs nearly always right, Objects, Complements and Adverbials less often, so sentences it is
likely to get wrong are marked unsure.
"""

from typing import Any

from ..vocab.nlp import _nlp

# A child's part in its clause, by its grammatical relation to the verb.
ROLE = {
    "nsubj": "S",
    "nsubjpass": "S",
    "expl": "S",
    "dobj": "O",
    "dative": "O",
    "iobj": "O",
    "attr": "C",
    "acomp": "C",
    "oprd": "C",
    "advmod": "A",
    "npadvmod": "A",
    "prep": "A",
    "agent": "A",
}
# Words that belong to the verb: its helpers, "not", a phrasal verb's particle.
VERB_PARTS = {"aux", "auxpass", "neg", "prt"}
# Subordinate clauses, by their relation to what they hang on; the part they play in the clause around them.
CLAUSES = {"relcl": ("relative", None), "advcl": ("adverbial", "A"), "ccomp": ("noun", "O"), "csubj": ("noun", "S")}
# Relations the small model often gets wrong, or that don't fit the five parts: worth an editor's look first.
DOUBTFUL = {"dep", "parataxis", "meta", "oprd", "intj"}
VERBS = {"VERB", "AUX"}


def _is_clause(tok: Any) -> bool:
    if tok.dep_ in CLAUSES:
        return tok.pos_ in VERBS
    # "the reason (that) birds sing": a finite clause hanging on a noun reads as a relative clause.
    if tok.dep_ == "acl" and tok.pos_ in VERBS:
        return any(c.dep_ in ("nsubj", "nsubjpass") for c in tok.children)
    # "about how light affects them": a clause after a preposition is a noun clause.
    return tok.dep_ == "pcomp" and tok.pos_ in VERBS and any(c.dep_ == "nsubj" for c in tok.children)


def _kind(tok: Any) -> tuple[str, str | None]:
    if tok.dep_ in CLAUSES:
        return CLAUSES[tok.dep_]
    return ("relative", None) if tok.dep_ == "acl" else ("noun", None)


def _runs(tokens: list[Any]) -> list[tuple[int, int]]:
    """Token lists as character spans of next-door tokens, without punctuation or "and"/"or" at either end."""
    out: list[tuple[int, int]] = []
    run: list[Any] = []
    for tok in [*sorted(tokens, key=lambda t: t.i), None]:
        if tok is not None and run and tok.i == run[-1].i + 1:
            run.append(tok)
            continue
        while run and (run[0].is_punct or run[0].dep_ == "cc"):
            run.pop(0)
        while run and (run[-1].is_punct or run[-1].dep_ == "cc"):
            run.pop()
        if run:
            out.append((run[0].idx, run[-1].idx + len(run[-1].text)))
        run = [tok] if tok is not None else []
    return out


def analyse(text: str) -> dict[str, Any]:
    """One sentence's parts and subordinate clauses, as character offsets into `text`, and whether it's unsure."""
    doc = _nlp()(text)
    heads = [t for t in doc if t.dep_ == "ROOT" or _is_clause(t)]
    # Verbs joined by "and"/"but" share their clause's kind ("Birds sing and insects swarm").
    for t in doc:
        if (
            t.dep_ == "conj"
            and t.pos_ in VERBS
            and t.head.i in {h.i for h in heads}
            and t.i not in {h.i for h in heads}
        ):
            heads.append(t)
    head_ids = {t.i for t in heads}

    def clause_of(tok: Any) -> int:
        # spaCy makes a new token object each time: compare positions, never objects.
        while tok.i not in head_ids and tok.head.i != tok.i:
            tok = tok.head
        return int(tok.i)

    parts: list[dict[str, Any]] = []
    clauses: list[dict[str, Any]] = []
    unsure = not any(t.dep_ == "ROOT" and t.pos_ in VERBS for t in doc)
    covered: set[int] = set()

    for head in heads:
        own = [t for t in head.subtree if clause_of(t) == head.i]
        # The verb group: the verb, its helpers, and verbs it leads on to ("came to rely on").
        group = [head]
        verb = [head]
        for v in group:
            for c in v.children:
                if c.dep_ in VERB_PARTS or (c.dep_ == "aux" and c.lower_ == "to"):
                    verb.append(c)
                elif c.dep_ == "xcomp" and c.pos_ in VERBS and c.i not in head_ids:
                    group.append(c)
                    verb.append(c)
        verb_ids = {t.i for t in verb}
        for start, end in _runs(verb):
            parts.append({"role": "V", "start": start, "end": end})
        covered |= verb_ids
        for v in group:
            for c in v.children:
                if c.i in verb_ids or c.i in head_ids:
                    continue
                unsure = unsure or c.dep_ in DOUBTFUL
                role = ROLE.get(c.dep_)
                if role is None:
                    continue
                tokens = [t for t in c.subtree if clause_of(t) == head.i and t.i not in verb_ids]
                # "make the night sky brighter": an Object followed by its own Complement is often parsed as one.
                if role == "O" and any(t.dep_ in ("amod", "acomp") and t.i > c.i for t in c.children):
                    unsure = True
                for start, end in _runs(tokens):
                    parts.append({"role": role, "start": start, "end": end})
                covered |= {t.i for t in tokens}
        if head.dep_ != "ROOT" and head.dep_ != "conj" and _is_clause(head):
            kind, role = _kind(head)
            spans = _runs(list(head.subtree))
            if spans:
                clauses.append({"kind": kind, "role": role, "start": spans[0][0], "end": spans[-1][1]})
        unsure = unsure or len([t for t in own if t.dep_ == "dobj"]) > 1

    # Words left without a part (other than small joining words) mean the parse didn't fit the five parts.
    loose = [
        t
        for t in doc
        if t.i not in covered and not t.is_punct and t.dep_ not in ("cc", "mark", "det", "case", "conj", "ROOT")
    ]
    unsure = unsure or any(t.pos_ in ("NOUN", "PROPN", "ADJ") for t in loose)
    parts.sort(key=lambda p: p["start"])
    clauses.sort(key=lambda c: (c["start"], -c["end"]))
    return {"parts": parts, "clauses": clauses, "unsure": unsure}


def analyse_sentences(sentences: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """
    Each sentence (`blockId`, `start` and `text`, as the API sends them) analysed, with offsets moved into its block:
    code points, as the API counts them.
    """
    out: list[dict[str, Any]] = []
    for s in sentences:
        found = analyse(s["text"])

        def moved(span: dict[str, Any], at: int = s["start"]) -> dict[str, Any]:
            return {**span, "start": span["start"] + at, "end": span["end"] + at}

        out.append(
            {
                "blockId": s["blockId"],
                "start": s["start"],
                "parts": [moved(p) for p in found["parts"]],
                "clauses": [moved(c) for c in found["clauses"]],
                "unsure": found["unsure"],
            }
        )
    return out
