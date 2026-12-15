import { DictionarySearchDocument, type DictionarySearchQuery } from "@english/graphql";
import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { DictionaryResults } from "../../components/dictionary-results";
import { WiktionaryCredit } from "../../components/wiktionary-credit";
import { ApiError, visitorQuery } from "../../lib/api";

export const metadata: Metadata = {
  title: "Dictionary",
  description:
    "Look up any English word: pronunciation, meaning and translation, with sounds for words from our lessons.",
};

const LETTERS = "abcdefghijklmnopqrstuvwxyz".split("");

/**
 * The Dictionary (ADR 0016): any English word (Wiktionary), its UK and US pronunciation, a short meaning and its
 * translation; words from our lessons are voiced and link to the lessons that use them.
 */
export default async function DictionaryPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; ours?: string }>;
}) {
  const { q: rawQ, ours: rawOurs } = await searchParams;
  const q = (rawQ ?? "").trim().slice(0, 60);
  const ours = rawOurs === "1";
  let words: DictionarySearchQuery["dictionarySearch"] = [];
  let problem: string | null = null;
  if (q) {
    const h = await headers();
    const visitor = h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? h.get("x-real-ip");
    try {
      words = (await visitorQuery(DictionarySearchDocument, { query: q, ours }, visitor ?? null)).dictionarySearch;
    } catch (error) {
      problem =
        error instanceof ApiError && error.code === "RATE_LIMITED"
          ? "You've looked up a lot of words in a short time. Wait a minute, then try again."
          : "The dictionary couldn't be searched just now. Try again in a moment.";
    }
  }
  const href = (params: { q?: string; ours?: boolean }) => {
    const p = new URLSearchParams();
    if (params.q) p.set("q", params.q);
    if (params.ours) p.set("ours", "1");
    const s = p.toString();
    return s ? `/dictionary?${s}` : "/dictionary";
  };
  return (
    <div className="flex flex-col gap-8">
      <header className="flex flex-col gap-2">
        <p className="font-sans text-sm font-semibold uppercase tracking-wide text-accent">Dictionary</p>
        <h1 className="text-4xl font-extrabold tracking-tight tracking-tight sm:text-5xl">Look up a word</h1>
        <p className="max-w-2xl text-muted">
          Pronunciation, a short meaning and a translation for any English word. Words from our lessons and the most
          common English words can be heard in UK and US English; lesson words link to the lessons that use them.
        </p>
      </header>

      <form role="search" action="/dictionary" className="flex flex-col gap-3 font-sans">
        <div className="flex gap-2">
          <label htmlFor="dictionary-q" className="sr-only">
            Word
          </label>
          <input
            id="dictionary-q"
            name="q"
            type="search"
            defaultValue={q}
            placeholder="Type a word, e.g. disrupt"
            autoComplete="off"
            className="w-full max-w-md rounded-full border border-line bg-surface px-5 py-2.5 text-base focus-visible:outline-2 focus-visible:outline-accent"
          />
          {ours ? <input type="hidden" name="ours" value="1" /> : null}
          <button
            type="submit"
            className="rounded-full bg-accent px-5 py-2.5 font-semibold text-on-accent hover:bg-accent-strong"
          >
            Search
          </button>
        </div>
        <nav aria-label="Browse by letter" className="flex flex-wrap gap-1">
          {LETTERS.map((l) => (
            <Link
              key={l}
              href={href({ q: l, ours })}
              aria-current={q === l ? "page" : undefined}
              className="grid size-8 place-items-center rounded-md text-sm font-semibold uppercase text-muted hover:bg-accent-soft hover:text-accent aria-[current=page]:bg-ink aria-[current=page]:text-paper"
            >
              {l}
            </Link>
          ))}
        </nav>
        <Link
          href={href({ q, ours: !ours })}
          role="switch"
          aria-checked={ours}
          className="group flex w-fit items-center gap-2 text-sm font-medium"
        >
          <span className="relative h-5 w-9 shrink-0 rounded-full bg-line transition-colors group-aria-checked:bg-accent">
            <span className="absolute top-0.5 left-0.5 size-4 rounded-full bg-surface shadow transition-transform group-aria-checked:translate-x-4" />
          </span>
          Only voiced words (our lessons and common words)
        </Link>
      </form>

      {problem ? (
        <p role="alert" className="rounded-2xl bg-bad-soft px-4 py-3 font-sans text-sm text-bad">
          {problem}
        </p>
      ) : q ? (
        words.length ? (
          <DictionaryResults words={words} />
        ) : (
          <p className="rounded-2xl border border-dashed border-line p-10 text-center font-sans text-muted">
            No {ours ? "voiced words" : "words"} start with “{q}”.
          </p>
        )
      ) : (
        <p className="font-sans text-muted">Type a word, or choose a letter.</p>
      )}

      <div className="flex flex-col gap-1 font-sans">
        <WiktionaryCredit className="text-xs" />
        <p className="text-xs text-muted">
          Translations marked “machine translation” were drafted by our own AI; sounds are ours.
        </p>
      </div>
    </div>
  );
}
