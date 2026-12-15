"use client";

import type { DictionarySearchQuery } from "@english/graphql";
import { titleCase } from "@english/config/title-case";
import Link from "next/link";
import { languageName } from "../lib/languages";
import { posLabel } from "../lib/part-of-speech";
import { TRANSLATION_LANGUAGES, useReadingPrefs } from "../lib/reading-prefs";
import { entryUrl } from "./wiktionary-credit";
import { WordDetails } from "./word-details";

type Word = DictionarySearchQuery["dictionarySearch"][number];

function Sound({ url, label, word }: { url: string | null | undefined; label: string; word: string }) {
  if (!url) return null;
  return (
    <button
      type="button"
      aria-label={`Hear “${word}”, ${label}`}
      onClick={() => void new Audio(url).play().catch(() => {})}
      className="rounded-full px-1.5 text-base leading-none hover:bg-accent-soft"
    >
      🔊
    </button>
  );
}

/** The Dictionary's results, with translations in the learner's chosen language (the reading pages' setting). */
export function DictionaryResults({ words }: { words: Word[] }) {
  const [prefs, update] = useReadingPrefs();
  const language = prefs.language;
  return (
    <section aria-label="Words" className="flex flex-col gap-3 font-sans">
      <label className="flex items-center gap-2 self-end text-sm">
        Translations in
        <select
          value={language}
          onChange={(e) => update({ language: e.target.value })}
          className="rounded-xl border border-line bg-surface px-3 py-1.5 text-sm"
        >
          {TRANSLATION_LANGUAGES.map((l) => (
            <option key={l} value={l}>
              {languageName(l)}
            </option>
          ))}
        </select>
      </label>
      <ul className="flex flex-col gap-3">
        {words.map((w) => {
          const translation = w.translations.find((t) => t.language === language);
          return (
            <li key={`${w.word}|${w.pos}`}>
              <article
                aria-labelledby={`w-${w.word}-${w.pos}`}
                className="flex flex-col gap-1.5 rounded-3xl border border-line/70 bg-surface shadow-soft p-5"
              >
                <div className="flex items-baseline gap-2">
                  <h2 id={`w-${w.word}-${w.pos}`} className="flex-1 text-lg">
                    <span className="font-semibold">{w.word}</span>{" "}
                    <span className="text-sm text-muted">({posLabel(w.word, w.pos)})</span>
                  </h2>
                  {/* Each word's source (CC BY-SA 4.0 attribution; the page's credit names the licence). */}
                  <a
                    href={entryUrl(w.word)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-xs text-muted underline underline-offset-2 hover:text-accent"
                  >
                    Wiktionary entry
                  </a>
                </div>
                {w.ipaUk || w.ipaUs ? (
                  <p className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
                    {(
                      [
                        ["UK", w.ipaUk, w.audioUk],
                        ["US", w.ipaUs, w.audioUs],
                      ] as const
                    ).map(([label, ipa, url]) => (
                      <span key={label} className="flex items-center gap-1">
                        <span className="text-xs font-semibold text-muted">{label}</span>
                        <span>{ipa ?? "—"}</span>
                        <Sound url={url} label={label} word={w.word} />
                      </span>
                    ))}
                  </p>
                ) : null}
                {/* With details, the meanings below take the short meaning's place. */}
                {w.definition && !w.details ? <p>{w.definition}</p> : null}
                {translation ? (
                  <p lang={language} className="font-semibold text-accent">
                    {translation.text}
                    {translation.source === "AI" ? (
                      <span className="ml-2 align-middle text-[0.7rem] font-normal text-muted">
                        machine translation
                      </span>
                    ) : null}
                  </p>
                ) : null}
                {w.details ? <WordDetails word={w.word} details={w.details} /> : null}
                {w.lessons.length ? (
                  <p className="text-sm text-muted">
                    In our lessons:{" "}
                    {w.lessons.map((l, i) => (
                      <span key={l.slug}>
                        {i ? ", " : ""}
                        <Link href={`/reading/${l.slug}`} className="font-medium text-accent hover:underline">
                          {titleCase(l.title)}
                        </Link>
                      </span>
                    ))}
                  </p>
                ) : null}
              </article>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
