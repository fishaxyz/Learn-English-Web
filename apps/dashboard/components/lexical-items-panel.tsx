"use client";

import type { LexicalItemFieldsFragment, LexicalItemKind } from "@english/graphql";
import { useCallback, useEffect, useId, useState, useTransition } from "react";
import * as actions from "../app/(editor)/lessons/[id]/actions";
import { ListFileError, readListFile } from "../lib/list-file";
import { Working } from "./working";

export const KIND_LABEL: Record<LexicalItemKind, string> = {
  KEYWORD: "Keyword",
  COLLOCATION: "Collocation",
  IDIOM: "Idiom",
  PHRASAL_VERB: "Phrasal verb",
  STRUCTURE: "Sentence structure",
  PARAPHRASE: "Paraphrase",
};
const KINDS = Object.keys(KIND_LABEL) as LexicalItemKind[];

/** The native languages a sheet's meanings and translations can be in (as the reading page's translations). */
const LANGUAGES = [
  { code: "vi", name: "Vietnamese" },
  { code: "fr", name: "French" },
  { code: "de", name: "German" },
];
const languageName = (code: string) => LANGUAGES.find((l) => l.code === code)?.name ?? code;

type Item = LexicalItemFieldsFragment;
/** How the lesson's vocabulary is added: not chosen yet, the editor's file, or the AI's suggestions. */
type Way = "choose" | "sheet" | "ai";

/** Counts for the Lexical vocabulary header. */
export function lexicalCounts(items: Item[]) {
  return {
    approved: items.filter((i) => i.status === "APPROVED").length,
    toCheck: items.filter((i) => i.status === "DRAFT").length,
  };
}

/** A blank sheet in the layout the reader understands, for editors to fill in. */
const TEMPLATE = `VOCABULARY – (lesson title)

A. Vocabulary

1. word (v) /pronunciation/ – meaning in the learners' language
the English definition
Usage: word + something; another pattern
Example: a sentence from the text.
→ its translation
Another example sentence.
→ its translation
Synonyms:
  synonym – when to use it (translation)
Note: a common mistake, the word family…
→ its translation, if any

B. Phrases & collocations

2. a phrase (phr) – meaning

C. Idioms

3. an idiom (idiom) – meaning

D. Useful structures

4. Only recently have + S + V3 – meaning
Use: when to use it (translation)
Example: a sentence from the text.
→ its translation

E. Paraphrase pairs

5. words in the text ↔ words in the question – meaning (Q1)
`;

function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

/** The item as learners will see it, all languages shown, for checking. */
function ItemPreview({ item }: { item: Item }) {
  const label = "font-semibold text-muted";
  return (
    <div className="flex flex-col gap-2 text-sm">
      {item.definition ? <p>{item.definition}</p> : null}
      {item.languages.map((l) => (
        <div key={l.language} className="flex flex-col gap-1 rounded-xl bg-paper px-3 py-2">
          <p>
            <span className={label}>{languageName(l.language)}: </span>
            {[l.meaning, l.definition].filter(Boolean).join(" · ") || "—"}
          </p>
          {l.notes.map((n, i) => (
            <p key={i} className="text-muted">
              Note: {n.text}
              {n.translation ? <> → {n.translation}</> : null}
            </p>
          ))}
        </div>
      ))}
      {item.pairedWith ? (
        <p>
          <span className={label}>In the question: </span>
          {item.pairedWith}
        </p>
      ) : null}
      {item.usage ? (
        <p>
          <span className={label}>Usage: </span>
          {item.usage}
        </p>
      ) : null}
      {item.examples.length ? (
        <div>
          <p className={label}>Examples</p>
          <ul className="flex flex-col gap-1 pl-4">
            {item.examples.map((e, i) => (
              <li key={i} className="list-disc">
                {e.text}{" "}
                {e.inText ? (
                  <span className="rounded-full bg-good-soft px-2 py-0.5 text-xs font-semibold text-good">
                    In the text
                  </span>
                ) : null}
                {e.translations.map((t) => (
                  <span key={t.language} className="block text-muted">
                    {t.language}: {t.text}
                  </span>
                ))}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {item.synonyms.length ? (
        <div>
          <p className={label}>Synonyms</p>
          <ul className="flex flex-col gap-1 pl-4">
            {item.synonyms.map((s, i) => (
              <li key={i} className="list-disc">
                <span className="font-semibold">{s.text}</span>
                {s.note ? ` – ${s.note}` : ""}
                {s.translations.length ? (
                  <span className="text-muted">
                    {" "}
                    ({s.translations.map((t) => `${t.language}: ${t.text}`).join("; ")})
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}

/**
 * Step 2 of a reading (ADRs 0011, 0030, 0031), in two cards:
 * - "Upload Vocabulary File": the editor's vocabulary sheet (a .txt or .docx file, or pasted) is read into items as
 *   written, its meanings in one native language; this card lists the lesson's vocabulary.
 * - "Suggested Lexical by AI": the local AI suggests more items from the saved script; approved ones join the list.
 * Owners and admins approve; editors add and remove. Approved items are highlighted in the script and the learner's
 * article, and learners study them in the Lexical Vocabulary tab, in their language.
 */
export function LexicalItemsPanel({
  resourceId,
  localizationId,
  lockVersion,
  editable,
  canApprove = true,
  hasScript,
  ensureSaved,
  items,
  onItems: setItems,
}: {
  resourceId: string;
  localizationId: string;
  lockVersion: number;
  editable: boolean;
  /** Owners and admins approve items (ADR 0030); editors add and remove them. */
  canApprove?: boolean;
  /** The script has text: the AI needs something to read. */
  hasScript: boolean;
  /** Saves the script first if it has unsaved changes; false when saving failed. */
  ensureSaved: () => Promise<boolean>;
  /** Kept by the page (its header sums it up, and the script highlights them). */
  items: Item[];
  onItems: (items: Item[]) => void;
}) {
  const [sheet, setSheet] = useState("");
  const [language, setLanguage] = useState("vi");
  const [kinds, setKinds] = useState<Record<string, LexicalItemKind>>({});
  const [message, setMessage] = useState<{ card: "sheet" | "ai"; tone: "good" | "bad"; text: string } | null>(null);
  const [suggestions, setSuggestions] = useState<actions.LexicalSuggestionsState>({
    state: "IDLE",
    usedLanguageModel: null,
  });
  const [pending, start] = useTransition();
  const sheetId = useId();
  const fileId = useId();
  const languageId = useId();
  const aiLanguageId = useId();

  const refresh = useCallback(async () => {
    const r = await actions.draftLexicalItems(resourceId);
    if (r.ok) {
      setItems(r.items);
      setSuggestions(r.suggestions);
    } else setMessage({ card: "sheet", tone: "bad", text: r.message });
  }, [resourceId, setItems]);

  // A saved script changes which examples are in the text: load what's there now.
  useEffect(() => {
    let live = true;
    void actions.draftLexicalItems(resourceId).then((r) => {
      if (live && r.ok) {
        setItems(r.items);
        setSuggestions(r.suggestions);
      }
    });
    return () => {
      live = false;
    };
  }, [lockVersion, resourceId, setItems]);

  // While the AI reads the script, look again every few seconds.
  useEffect(() => {
    if (suggestions.state !== "WORKING") return;
    const timer = setInterval(() => void refresh(), 5000);
    return () => clearInterval(timer);
  }, [suggestions.state, refresh]);

  // The AI's drafts wait in their own card; once approved (or listed by a sheet), they're the lesson's vocabulary.
  const aiDrafts = items.filter((i) => i.source === "AI" && i.status === "DRAFT");
  const lessonItems = items.filter((i) => !(i.source === "AI" && i.status === "DRAFT"));
  const { approved, toCheck } = lexicalCounts(lessonItems);
  const canAct = editable && !pending;
  const kindOf = (i: Item) => kinds[i.id] ?? i.kind;
  const forget = (ids: string[]) =>
    setKinds((now) => Object.fromEntries(Object.entries(now).filter(([id]) => !ids.includes(id))));
  const plural = (n: number) => `${n} item${n === 1 ? "" : "s"}`;

  async function pick(file: File | undefined) {
    if (!file) return;
    try {
      setSheet(await readListFile(file));
      setMessage({ card: "sheet", tone: "good", text: `Read “${file.name}”: check the language, then add the sheet.` });
    } catch (error) {
      const text = error instanceof ListFileError ? error.message : "That file couldn't be read.";
      setMessage({ card: "sheet", tone: "bad", text });
    }
  }

  function add() {
    start(async () => {
      const r = await actions.addLexicalSheet(localizationId, sheet, language);
      if (!r.ok) return setMessage({ card: "sheet", tone: "bad", text: r.message });
      setSheet("");
      setMessage({
        card: "sheet",
        tone: "good",
        text: `Added ${plural(r.added)}${r.updated ? `, updated ${plural(r.updated)} (check them again)` : ""}.`,
      });
      await refresh();
    });
  }

  function approve(list: Item[], card: "sheet" | "ai") {
    start(async () => {
      const r = await actions.approveLexicalItems(
        localizationId,
        list.map((i) => ({ id: i.id, kind: kindOf(i) }))
      );
      if (!r.ok) return setMessage({ card, tone: "bad", text: r.message });
      forget(list.map((i) => i.id));
      setMessage({
        card,
        tone: "good",
        text:
          card === "ai"
            ? `Approved ${plural(r.count)}: added to the lesson's vocabulary.`
            : `Approved ${plural(r.count)}.`,
      });
      await refresh();
    });
  }

  function remove(item: Item, card: "sheet" | "ai") {
    start(async () => {
      const r = await actions.deleteLexicalItems(localizationId, [item.id]);
      if (!r.ok) return setMessage({ card, tone: "bad", text: r.message });
      forget([item.id]);
      setMessage({ card, tone: "good", text: `Removed “${item.text}”.` });
      await refresh();
    });
  }

  function suggest() {
    start(async () => {
      if (!(await ensureSaved())) return;
      const r = await actions.suggestLexicalItems(localizationId, language);
      if (!r.ok) setMessage({ card: "ai", tone: "bad", text: r.message });
      else setMessage(null);
      await refresh();
    });
  }

  const button = "rounded-full px-3 py-1 text-sm font-semibold disabled:opacity-50";
  const primary = `${button} bg-accent text-on-accent hover:bg-accent-strong`;
  const secondary = `${button} border border-line bg-surface hover:border-accent`;
  const input = "rounded-xl border border-line bg-paper px-3 py-2 text-sm disabled:opacity-70";
  const card = "flex flex-col gap-4 rounded-2xl border border-line bg-paper p-4";

  const note = (which: "sheet" | "ai") =>
    message?.card === which ? (
      <p role="status" className={`text-sm ${message.tone === "bad" ? "text-bad" : "text-good"}`}>
        {message.text}
      </p>
    ) : null;

  const languagePicker = (id: string, label: string) => (
    <>
      <label htmlFor={id} className="text-sm">
        {label}
      </label>
      <select id={id} value={language} onChange={(e) => setLanguage(e.target.value)} className={input}>
        {LANGUAGES.map((l) => (
          <option key={l.code} value={l.code}>
            {l.name}
          </option>
        ))}
      </select>
    </>
  );

  /** Items, each opening to everything it says, with its kind, Remove and (owners and admins) Approve. */
  const list = (shown: Item[], which: "sheet" | "ai") => (
    <ol className="flex flex-col gap-2">
      {shown.map((item) => {
        const kind = kindOf(item);
        const changed = kind !== item.kind;
        const name = `“${item.text}”`;
        const meaning = item.languages.find((l) => l.meaning)?.meaning;
        return (
          <li key={item.id} className="rounded-2xl border border-line bg-surface">
            <details className="group">
              <summary className="flex cursor-pointer flex-wrap items-center gap-x-2 gap-y-1 p-4">
                <span className="font-semibold">{item.text}</span>
                {item.partOfSpeech ? <span className="text-sm text-muted">({item.partOfSpeech})</span> : null}
                {item.pronunciation ? <span className="text-sm text-muted">{item.pronunciation}</span> : null}
                {item.question ? (
                  <span className="rounded-full bg-sky px-2 py-0.5 text-xs font-semibold text-on-pastel">
                    {item.question}
                  </span>
                ) : null}
                {meaning ? <span className="text-sm text-muted">– {meaning}</span> : null}
                <span className="ml-auto flex items-center gap-2">
                  {item.source === "AI" ? (
                    <span className="rounded-full bg-pink px-2 py-0.5 text-xs font-semibold text-on-pastel">AI</span>
                  ) : null}
                  {item.languages.map((l) => (
                    <span key={l.language} className="text-xs font-semibold uppercase text-muted">
                      {l.language}
                    </span>
                  ))}
                  <span
                    className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
                      changed
                        ? "bg-sun text-on-pastel"
                        : item.status === "APPROVED"
                          ? "bg-good-soft text-good"
                          : "bg-sky text-on-pastel"
                    }`}
                  >
                    {changed ? "Edited" : item.status === "APPROVED" ? "Approved" : "Draft"}
                  </span>
                </span>
              </summary>
              <div className="flex flex-col gap-3 border-t border-line p-4">
                <ItemPreview item={item} />
                <div className="flex flex-wrap items-center gap-2">
                  <label className="flex items-center gap-2 text-sm">
                    Kind
                    <select
                      value={kind}
                      disabled={!canAct || !canApprove}
                      aria-label={`Kind of ${name}`}
                      onChange={(e) => setKinds((now) => ({ ...now, [item.id]: e.target.value as LexicalItemKind }))}
                      className={input}
                    >
                      {KINDS.map((k) => (
                        <option key={k} value={k}>
                          {KIND_LABEL[k]}
                        </option>
                      ))}
                    </select>
                  </label>
                  {editable ? (
                    <span className="ml-auto flex gap-2">
                      <button
                        type="button"
                        aria-label={`Remove ${name}`}
                        onClick={() => remove(item, which)}
                        disabled={!canAct}
                        className={secondary}
                      >
                        Remove
                      </button>
                      {canApprove && (item.status === "DRAFT" || changed) ? (
                        <button
                          type="button"
                          aria-label={`Approve ${name}`}
                          onClick={() => approve([item], which)}
                          disabled={!canAct}
                          className={primary}
                        >
                          ✓ Approve
                        </button>
                      ) : null}
                    </span>
                  ) : null}
                </div>
              </div>
            </details>
          </li>
        );
      })}
    </ol>
  );

  const approveAll = (drafts: Item[], which: "sheet" | "ai") =>
    editable && drafts.length ? (
      canApprove ? (
        <button type="button" onClick={() => approve(drafts, which)} disabled={!canAct} className={primary}>
          ✓ Approve all drafts ({drafts.length})
        </button>
      ) : (
        <span className="text-sm text-muted">An owner or admin checks and approves these.</span>
      )
    ) : null;

  // One way at a time (ADR 0031): the file or the AI. A lesson that has items already opens on the way they came.
  const [picked, setPicked] = useState<Way | null>(null);
  const inferred: Way = items.some((i) => i.source === "SHEET")
    ? "sheet"
    : items.some((i) => i.source === "AI") || suggestions.state !== "IDLE"
      ? "ai"
      : "choose";
  const way = picked ?? inferred;

  /** "Start over": every item of the draft goes (after a confirm), then the choice is offered again. */
  function startOver() {
    if (items.length && !window.confirm(`Start over? This removes all ${plural(items.length)} from this draft.`)) {
      return;
    }
    start(async () => {
      if (items.length) {
        const r = await actions.deleteLexicalItems(
          localizationId,
          items.map((i) => i.id)
        );
        if (!r.ok) return setMessage({ card: way === "ai" ? "ai" : "sheet", tone: "bad", text: r.message });
      }
      setSheet("");
      setKinds({});
      setMessage(null);
      setPicked("choose");
      await refresh();
    });
  }
  const startOverButton = editable ? (
    <button
      type="button"
      onClick={startOver}
      disabled={!canAct || suggestions.state === "WORKING"}
      title={suggestions.state === "WORKING" ? "Wait for the AI to finish" : undefined}
      className={secondary}
    >
      ↺ Start over
    </button>
  ) : null;

  const aiStatus =
    suggestions.state === "IDLE"
      ? hasScript
        ? "Click “Suggest with AI”: the local AI reads the script and suggests more words, collocations, idioms and phrasal verbs, with their meanings, for you to check."
        : "Write and save the script first: the AI reads it."
      : suggestions.state === "FAILED"
        ? "The AI couldn't finish. Try “Suggest again”."
        : suggestions.usedLanguageModel === false && !items.some((i) => i.source === "AI")
          ? "The local AI wasn't running, so nothing was suggested. Start it, then “Suggest again”."
          : aiDrafts.length
            ? `${plural(aiDrafts.length)} to check. Approved ones join the lesson's vocabulary and are highlighted in the script.`
            : "Nothing waiting: every suggestion has been approved or removed.";

  if (way === "choose") {
    const option =
      "flex cursor-pointer flex-col gap-1 rounded-2xl border border-line bg-surface p-4 hover:border-accent has-[:checked]:border-accent has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-accent";
    return (
      <fieldset className={card} disabled={!editable}>
        <legend className="sr-only">How to add the vocabulary</legend>
        <p className="text-lg font-bold" aria-hidden="true">
          How do you want to add the vocabulary?
        </p>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className={option}>
            <span className="flex items-center gap-2 font-semibold">
              <input
                type="radio"
                name={`${sheetId}-way`}
                onChange={() => setPicked("sheet")}
                className="accent-accent"
              />
              Upload Vocabulary File
            </span>
            <span className="text-sm text-muted">Your own vocabulary sheet (.txt or .docx), read as you wrote it.</span>
          </label>
          <label className={option}>
            <span className="flex items-center gap-2 font-semibold">
              <input type="radio" name={`${sheetId}-way`} onChange={() => setPicked("ai")} className="accent-accent" />
              Suggest with AI
            </span>
            <span className="text-sm text-muted">
              The local AI reads the script and suggests words, collocations, idioms and phrasal verbs, explained.
            </span>
          </label>
        </div>
        <p className="text-sm text-muted">
          Choose one. You can start over later to use the other way (that removes the items added).
        </p>
      </fieldset>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {way === "sheet" ? (
        <section aria-labelledby={`${sheetId}-title`} className={card}>
          <header className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <h3 id={`${sheetId}-title`} className="text-lg font-bold">
              Upload Vocabulary File
            </h3>
            <span className="ml-auto flex flex-wrap items-center gap-3">
              {lessonItems.length ? (
                <span className="text-sm text-muted" aria-live="polite">
                  {approved} approved · {toCheck} to check
                </span>
              ) : null}
              {startOverButton}
            </span>
          </header>
          <p className="text-sm text-muted">
            Your vocabulary sheet: keywords, collocations, idioms, structures and paraphrase pairs with your own
            explanations, read as you wrote them. Approved items are highlighted in the script and the learner&apos;s
            article, and learners study them in the Lexical Vocabulary tab, in their own language.
          </p>
          {editable ? (
            <div className="flex flex-col gap-2 rounded-2xl border border-line bg-surface p-4">
              <label htmlFor={sheetId} className="text-sm font-semibold">
                Vocabulary sheet <span className="font-normal text-muted">(choose a file, or paste it here)</span>
              </label>
              <textarea
                id={sheetId}
                value={sheet}
                onChange={(e) => setSheet(e.target.value)}
                placeholder={
                  "A. Vocabulary\n1. disrupt (v) /dɪsˈrʌpt/ – làm gián đoạn\nto stop something from continuing…"
                }
                rows={5}
                className={`${input} font-mono`}
              />
              <div className="flex flex-wrap items-center gap-2">
                <label htmlFor={fileId} className={`${secondary} cursor-pointer`}>
                  Choose a file (.txt or .docx)
                </label>
                <input
                  id={fileId}
                  type="file"
                  accept=".txt,.docx,text/plain,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                  className="sr-only"
                  onChange={(e) => {
                    void pick(e.target.files?.[0]);
                    e.target.value = "";
                  }}
                />
                <button
                  type="button"
                  onClick={() => download("vocabulary-sheet-template.txt", TEMPLATE)}
                  className={secondary}
                >
                  Download a blank template
                </button>
                <span className="ml-auto flex items-center gap-2">
                  {languagePicker(languageId, "Meanings and translations in")}
                </span>
                <button type="button" onClick={add} disabled={!sheet.trim() || !canAct} className={primary}>
                  {pending ? "Working…" : "Add the sheet"}
                </button>
              </div>
            </div>
          ) : null}
          {approveAll(
            lessonItems.filter((i) => i.status === "DRAFT"),
            "sheet"
          )}
          {note("sheet")}
          {lessonItems.length ? (
            list(lessonItems, "sheet")
          ) : (
            <p className="text-sm text-muted">No vocabulary yet: add the lesson&apos;s sheet above.</p>
          )}
        </section>
      ) : (
        <section aria-labelledby={`${aiLanguageId}-title`} className={card}>
          <header className="flex flex-wrap items-center gap-2">
            <h3 id={`${aiLanguageId}-title`} className="text-lg font-bold">
              Suggested Lexical by AI
            </h3>
            <span className="ml-auto flex flex-wrap items-center gap-2">
              {editable && suggestions.state !== "WORKING" ? (
                <>
                  {languagePicker(aiLanguageId, "Meanings in")}
                  <button
                    type="button"
                    onClick={suggest}
                    disabled={!canAct || !hasScript}
                    title={hasScript ? undefined : "Write the script first"}
                    className={suggestions.state === "IDLE" ? primary : secondary}
                  >
                    {pending ? "Starting…" : suggestions.state === "IDLE" ? "Suggest with AI" : "Suggest again"}
                  </button>
                </>
              ) : null}
              {startOverButton}
            </span>
          </header>
          {suggestions.state === "WORKING" ? (
            <Working
              label="The local AI is reading the script for vocabulary…"
              note="It chooses words, collocations, idioms and phrasal verbs and explains each one: a few minutes. You can keep working; they appear here to check."
            />
          ) : (
            <p className="text-sm text-muted" aria-live="polite">
              {aiStatus}
            </p>
          )}
          {approveAll(aiDrafts, "ai")}
          {note("ai")}
          {aiDrafts.length ? list(aiDrafts, "ai") : null}
          {lessonItems.length ? (
            <div className="flex flex-col gap-2 border-t border-line pt-4">
              <h4 className="flex flex-wrap items-baseline gap-2 font-semibold">
                In the lesson
                <span className="text-sm font-normal text-muted" aria-live="polite">
                  {approved} approved
                </span>
              </h4>
              {list(lessonItems, "ai")}
            </div>
          ) : null}
        </section>
      )}
    </div>
  );
}
