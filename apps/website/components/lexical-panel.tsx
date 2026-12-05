"use client";

import type { LexicalItemKind, ReadingLessonQuery } from "@english/graphql";
import { useEffect, useRef, useState, type ReactNode } from "react";

type Lesson = Extract<NonNullable<ReadingLessonQuery["resourceBySlug"]>, { lexicalItems: unknown }>;
export type LexicalItem = Lesson["lexicalItems"][number];

/** Each kind's name and colours: a soft card background, and a darker ink for its label and dot. */
const KIND: Record<LexicalItemKind, { one: string; many: string; card: string; ink: string; dot: string }> = {
  KEYWORD: {
    one: "Keyword",
    many: "Keywords",
    card: "bg-kind-keyword",
    ink: "text-kind-keyword-ink",
    dot: "bg-kind-keyword-ink",
  },
  COLLOCATION: {
    one: "Collocation",
    many: "Collocations",
    card: "bg-kind-collocation",
    ink: "text-kind-collocation-ink",
    dot: "bg-kind-collocation-ink",
  },
  IDIOM: { one: "Idiom", many: "Idioms", card: "bg-kind-idiom", ink: "text-kind-idiom-ink", dot: "bg-kind-idiom-ink" },
  PHRASAL_VERB: {
    one: "Phrasal verb",
    many: "Phrasal verbs",
    card: "bg-kind-phrasal",
    ink: "text-kind-phrasal-ink",
    dot: "bg-kind-phrasal-ink",
  },
  STRUCTURE: {
    one: "Sentence structure",
    many: "Sentence structures",
    card: "bg-kind-structure",
    ink: "text-kind-structure-ink",
    dot: "bg-kind-structure-ink",
  },
  PARAPHRASE: {
    one: "Paraphrase",
    many: "Paraphrases",
    card: "bg-kind-paraphrase",
    ink: "text-kind-paraphrase-ink",
    dot: "bg-kind-paraphrase-ink",
  },
};
const ORDER = Object.keys(KIND) as LexicalItemKind[];

/** The sentence with the item's words in bold (a structure's fixed words, before its first "+"). */
function withItem(sentence: string, item: string): ReactNode {
  const words = (item.split(/\s\+\s/)[0] ?? "").trim();
  const at = words ? sentence.toLowerCase().indexOf(words.toLowerCase()) : -1;
  if (at < 0) return sentence;
  return (
    <>
      {sentence.slice(0, at)}
      <strong className="font-semibold text-ink">{sentence.slice(at, at + words.length)}</strong>
      {sentence.slice(at + words.length)}
    </>
  );
}

const translationIn = (language: string, translations: { language: string; text: string }[]) =>
  translations.find((t) => t.language === language)?.text ?? null;

/** The item said aloud, UK and US (ADR 0015). */
function Sounds({ item }: { item: LexicalItem }) {
  return (
    <>
      {(
        [
          ["UK", item.audioUk],
          ["US", item.audioUs],
        ] as const
      ).map(([label, url]) =>
        url ? (
          <button
            key={label}
            type="button"
            aria-label={`Hear “${item.text}”, ${label}`}
            onClick={() => void new Audio(url).play().catch(() => {})}
            className="rounded-full border border-line bg-surface px-2 py-0.5 text-xs font-semibold hover:border-accent"
          >
            🔊 {label}
          </button>
        ) : null
      )}
    </>
  );
}

/** One item: closed, its words, kind and meaning; open, everything the sheet says about it. */
function Card({
  item,
  language,
  open,
  onToggle,
  inPopover = false,
}: {
  item: LexicalItem;
  language: string;
  open: boolean;
  onToggle: () => void;
  /** Shown from the article (its own ids, no frame: the popover has one). */
  inPopover?: boolean;
}) {
  const own = item.languages.find((l) => l.language === language);
  const [inText, others] = [item.examples.filter((e) => e.inText), item.examples.filter((e) => !e.inText)];
  const label = "text-xs font-semibold uppercase tracking-wide text-muted";
  const example = (e: LexicalItem["examples"][number]) => {
    const translation = translationIn(language, e.translations);
    return (
      <li key={e.text} className="flex flex-col gap-0.5">
        <span>{withItem(e.text, item.text)}</span>
        {translation ? (
          <span lang={language} className="text-sm text-muted">
            {translation}
          </span>
        ) : null}
      </li>
    );
  };
  const id = `${inPopover ? "popover" : "item"}-${item.id}`;
  const body = `${id}-body`;
  return (
    <article aria-labelledby={id} className={inPopover ? "bg-surface" : "rounded-2xl border border-line bg-surface"}>
      <div className="flex items-start">
        <h3 id={id} className="min-w-0 flex-1">
          <button
            type="button"
            aria-expanded={open}
            aria-controls={body}
            onClick={onToggle}
            className="flex w-full flex-col gap-1 rounded-2xl p-5 text-left hover:bg-paper/60 focus-visible:outline-2 focus-visible:outline-accent"
          >
            <span className="flex w-full flex-wrap items-baseline gap-x-2 gap-y-1">
              <span className="text-lg font-semibold">{item.text}</span>
              {item.partOfSpeech ? <span className="text-sm text-muted">({item.partOfSpeech})</span> : null}
              {item.pronunciation ? <span className="text-sm text-muted">{item.pronunciation}</span> : null}
              <span className="ml-auto flex items-center gap-1.5">
                {item.question ? (
                  <span className="rounded-full bg-paper px-2 py-0.5 text-xs font-semibold text-ink">
                    {item.question}
                  </span>
                ) : null}
                <span aria-hidden="true" className={`text-muted transition-transform ${open ? "rotate-180" : ""}`}>
                  ▾
                </span>
              </span>
            </span>
            {own?.meaning ? (
              <span lang={language} className="text-base font-semibold text-accent">
                {own.meaning}
              </span>
            ) : null}
          </button>
        </h3>
        {/* The item said aloud (ADR 0015): outside the open/close button, so listening doesn't fold the card. */}
        {item.audioUk || item.audioUs ? (
          <span className="flex shrink-0 gap-1.5 py-5 pr-5">
            <Sounds item={item} />
          </span>
        ) : null}
      </div>
      <div id={body} hidden={!open} className="flex flex-col gap-4 px-5 pb-5">
        {item.definition || own?.definition ? (
          <div className="flex flex-col gap-1">
            {item.definition ? <p>{item.definition}</p> : null}
            {own?.definition ? (
              <p lang={language} className="text-sm text-muted">
                {own.definition}
              </p>
            ) : null}
          </div>
        ) : null}

        {item.pairedWith ? (
          // The heading is the text's words; the question rewords them.
          <div className="flex flex-col gap-1 rounded-xl bg-paper px-3 py-2">
            <p className={label}>In the question</p>
            <p>{item.pairedWith}</p>
          </div>
        ) : null}

        {item.usage ? (
          <div className="flex flex-col gap-1">
            <p className={label}>How to use it</p>
            <p className="rounded-xl bg-paper px-3 py-2 font-mono text-sm">{item.usage}</p>
          </div>
        ) : null}

        {inText.length ? (
          <div className="flex flex-col gap-1 border-l-2 border-accent/40 pl-3">
            <p className={label}>In the text</p>
            <ul className="flex flex-col gap-2">{inText.map(example)}</ul>
          </div>
        ) : null}
        {others.length ? (
          <div className="flex flex-col gap-1">
            <p className={label}>{inText.length ? "More examples" : "Examples"}</p>
            <ul className="flex flex-col gap-2">{others.map(example)}</ul>
          </div>
        ) : null}

        {item.synonyms.length ? (
          <div className="flex flex-col gap-1">
            <p className={label}>Synonyms</p>
            <ul className="flex flex-col gap-1.5">
              {item.synonyms.map((s) => {
                const translation = translationIn(language, s.translations);
                return (
                  <li key={s.text} className="text-sm">
                    <span className="rounded-full bg-paper px-2.5 py-0.5 font-semibold text-ink">{s.text}</span>
                    {s.note ? <span className="text-muted"> {s.note}</span> : null}
                    {translation ? (
                      <span lang={language} className="text-muted">
                        {" "}
                        ({translation})
                      </span>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          </div>
        ) : null}

        {own?.notes.length ? (
          <ul className="flex flex-col gap-2 rounded-xl bg-paper px-3 py-2 text-sm text-ink">
            {own.notes.map((n) => (
              <li key={n.text} lang={language}>
                <span className="font-semibold">Note: </span>
                {n.text}
                {n.translation ? <span className="block text-muted">{n.translation}</span> : null}
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </article>
  );
}

const POPOVER_WIDTH = 380;
const PHONE = 640;

/**
 * A highlighted item in the article, tapped (ADR 0031): a short card, beside the words on a computer and as a sheet at
 * the bottom of a phone's screen: its words, kind, pronunciation, meaning in the learner's language and a short
 * definition. "See more detail in the Lexical Vocabulary" opens the item's full card in that tab. Escape, a tap
 * elsewhere or ✕ closes it.
 */
export function LexicalItemPopover({
  item,
  language,
  rect,
  onClose,
  onSeeMore,
}: {
  item: LexicalItem;
  language: string;
  rect: { top: number; bottom: number; left: number };
  onClose: () => void;
  /** Goes to the item in the Lexical Vocabulary tab. */
  onSeeMore: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    const onDown = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) onClose();
    };
    const onScroll = () => window.innerWidth >= PHONE && onClose();
    const timer = setTimeout(() => document.addEventListener("pointerdown", onDown), 0);
    document.addEventListener("keydown", onKey);
    window.addEventListener("scroll", onScroll, { passive: true });
    box.current?.focus();
    return () => {
      clearTimeout(timer);
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", onScroll);
    };
  }, [onClose]);

  const phone = typeof window !== "undefined" && window.innerWidth < PHONE;
  const below = rect.bottom + 8;
  const style = phone
    ? undefined
    : {
        left: Math.min(Math.max(12, rect.left), window.innerWidth - POPOVER_WIDTH - 12),
        ...(below + 260 > window.innerHeight ? { bottom: window.innerHeight - rect.top + 8 } : { top: below }),
        width: POPOVER_WIDTH,
      };
  const k = KIND[item.kind];
  const own = item.languages.find((l) => l.language === language);
  return (
    <div
      ref={box}
      role="dialog"
      aria-label={`${item.text}: ${k.one}`}
      tabIndex={-1}
      style={style}
      className={`z-50 flex max-h-[70vh] flex-col gap-3 overflow-y-auto border border-line bg-surface p-5 font-sans text-ink shadow-xl outline-none ${
        phone ? "fixed inset-x-0 bottom-0 rounded-t-2xl pb-6" : "fixed rounded-2xl"
      }`}
    >
      <div className="flex items-center gap-2">
        <span className={`flex items-center gap-1.5 text-xs font-bold tracking-wide uppercase ${k.ink}`}>
          <span aria-hidden="true" className={`size-2 rounded-full ${k.dot}`} />
          {k.one}
        </span>
        <button
          type="button"
          aria-label="Close"
          onClick={onClose}
          className="ml-auto rounded-full px-2 text-lg leading-none text-muted hover:text-ink"
        >
          ×
        </button>
      </div>
      <div className="flex flex-col gap-1">
        <p className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
          <span className="text-lg font-semibold">{item.text}</span>
          {item.partOfSpeech ? <span className="text-sm text-muted">({item.partOfSpeech})</span> : null}
          {item.pronunciation ? <span className="text-sm text-muted">{item.pronunciation}</span> : null}
        </p>
        {item.audioUk || item.audioUs ? (
          <span className="flex gap-1.5">
            <Sounds item={item} />
          </span>
        ) : null}
      </div>
      {own?.meaning ? (
        <p lang={language} className="text-base font-semibold text-accent">
          {own.meaning}
        </p>
      ) : null}
      {item.definition ? <p className="line-clamp-3 text-sm text-ink">{item.definition}</p> : null}
      <button
        type="button"
        onClick={onSeeMore}
        className="mt-1 flex items-center justify-center gap-1.5 rounded-full bg-accent px-4 py-2 text-sm font-semibold text-on-accent hover:bg-accent-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
      >
        See more detail in the Lexical Vocabulary <span aria-hidden="true">→</span>
      </button>
    </div>
  );
}

/**
 * The lesson's Lexical Vocabulary tab (ADRs 0010, 0011): the editor's own vocabulary sheet (keywords, collocations,
 * idioms, structures and paraphrase pairs), with meanings and translations in the learner's chosen language. For
 * studying on one's own: nothing to save. The items are also highlighted in the article (ADR 0031).
 */
export function LexicalPanel({
  items,
  language,
  focus = null,
}: {
  items: LexicalItem[];
  language: string;
  /** An item to show (from the article's keyword popup): its card opens, scrolled to and briefly lit up. */
  focus?: { id: string; at: number } | null;
}) {
  const [kind, setKind] = useState<LexicalItemKind | null>(null);
  // Cards start closed: a list of words and meanings to scan, each opened to study it.
  const [opened, setOpened] = useState<Set<string>>(() => new Set());
  // A new ask to show an item: open its card, and show every kind if a filter would hide it.
  const [seenFocus, setSeenFocus] = useState<number | null>(null);
  if (focus && focus.at !== seenFocus) {
    setSeenFocus(focus.at);
    const target = items.find((i) => i.id === focus.id);
    if (target && kind && kind !== target.kind) setKind(null);
    if (!opened.has(focus.id)) setOpened(new Set(opened).add(focus.id));
  }
  // …then bring it into view under the sticky tabs, with focus on its card for keyboards and screen readers.
  useEffect(() => {
    if (!focus) return;
    const frame = requestAnimationFrame(() => {
      const card = document.getElementById(`lexical-item-${focus.id}`);
      card?.scrollIntoView({ behavior: "smooth", block: "start" });
      card?.querySelector<HTMLButtonElement>("h3 button")?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [focus]);
  if (!items.length) return <p className="text-muted">There is no lexical vocabulary for this lesson yet.</p>;
  const kinds = ORDER.filter((k) => items.some((i) => i.kind === k));
  const shown = kind ? items.filter((i) => i.kind === kind) : items;
  const allOpen = shown.every((i) => opened.has(i.id));
  const toggle = (id: string) =>
    setOpened((now) => {
      const next = new Set(now);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  const chip =
    "rounded-full border border-line bg-surface px-3 py-1 text-sm font-semibold hover:border-accent aria-pressed:border-ink aria-pressed:bg-ink aria-pressed:text-paper";
  return (
    <section aria-labelledby="lexical-heading" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="lexical-heading" className="text-2xl font-extrabold tracking-tight">
          Lexical vocabulary
        </h2>
        <button
          type="button"
          onClick={() =>
            setOpened((now) => {
              const next = new Set(now);
              for (const i of shown) {
                if (allOpen) next.delete(i.id);
                else next.add(i.id);
              }
              return next;
            })
          }
          className="rounded-full border border-line bg-surface px-3 py-1 text-sm font-semibold hover:border-accent"
        >
          {allOpen ? "Close all" : "Open all"}
        </button>
      </div>
      {kinds.length > 1 ? (
        <div role="group" aria-label="Show" className="flex flex-wrap gap-2">
          <button type="button" aria-pressed={kind === null} onClick={() => setKind(null)} className={chip}>
            All ({items.length})
          </button>
          {kinds.map((k) => (
            <button
              key={k}
              type="button"
              aria-pressed={kind === k}
              onClick={() => setKind(k)}
              className={`${chip} inline-flex items-center gap-1.5`}
            >
              <span aria-hidden="true" className={`size-2.5 rounded-full ${KIND[k].dot}`} />
              {KIND[k].many} ({items.filter((i) => i.kind === k).length})
            </button>
          ))}
        </div>
      ) : null}
      {/* One coloured panel per kind, its items inside: under All every kind in turn, or just the one chosen. */}
      {(kind ? [kind] : kinds).map((k) => {
        const group = items.filter((i) => i.kind === k);
        return (
          <section
            key={k}
            aria-labelledby={`kind-${k}`}
            className={`flex flex-col gap-3 rounded-3xl p-4 sm:p-5 ${KIND[k].card}`}
          >
            <h3
              id={`kind-${k}`}
              className={`flex items-center gap-2 font-display text-lg font-semibold ${KIND[k].ink}`}
            >
              <span aria-hidden="true" className={`size-2.5 rounded-full ${KIND[k].dot}`} />
              {KIND[k].many} <span className="font-sans text-sm font-normal">({group.length})</span>
            </h3>
            <ul className="flex flex-col gap-2.5">
              {group.map((item) => (
                <li
                  key={focus?.id === item.id ? `${item.id}:${focus.at}` : item.id}
                  id={`lexical-item-${item.id}`}
                  className={`scroll-mt-28 rounded-2xl ${focus?.id === item.id ? "lexical-flash" : ""}`}
                >
                  <Card item={item} language={language} open={opened.has(item.id)} onToggle={() => toggle(item.id)} />
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </section>
  );
}
