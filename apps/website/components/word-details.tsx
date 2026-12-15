"use client";

import type { DictionarySearchQuery } from "@english/graphql";
import { useState } from "react";
import { posLabel } from "../lib/part-of-speech";

type Details = NonNullable<DictionarySearchQuery["dictionarySearch"][number]["details"]>;
type Example = Details["meanings"][number]["example"];
type Choice = { group: "meaning" | "family" | "synonym"; index: number };

/** The sentence with its word marked (start and end count code points, as the API does). */
function Sentence({ example }: { example: Example }) {
  const chars = Array.from(example.text);
  return (
    <>
      {chars.slice(0, example.start).join("")}
      <mark className="rounded-md bg-[#f6cf4a] px-1 font-semibold text-[#17211f] [box-decoration-break:clone]">
        {chars.slice(example.start, example.end).join("")}
      </mark>
      {chars.slice(example.end).join("")}
    </>
  );
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div role="group" aria-label={title} className="flex flex-col gap-2">
      <p className="self-start rounded-md bg-ink px-2.5 py-0.5 text-xs font-extrabold tracking-wider text-paper uppercase">
        {title}
      </p>
      <div className="flex flex-wrap gap-2">{children}</div>
    </div>
  );
}

const chip =
  "rounded-xl border border-line bg-surface px-3 py-1.5 text-left text-sm transition hover:border-ink focus-visible:outline-2 focus-visible:outline-accent aria-pressed:border-[#17211f] aria-pressed:bg-[#f6cf4a] aria-pressed:font-semibold aria-pressed:text-[#17211f]";

/**
 * A word's details (ADR 0044): its meanings, word family and synonyms, each a button. The example above shows the
 * chosen one in a sentence, marked; a synonym's sentence is the first meaning's with the synonym in its place.
 */
export function WordDetails({ word, details }: { word: string; details: Details }) {
  const [choice, setChoice] = useState<Choice>({ group: "meaning", index: 0 });
  const picked =
    choice.group === "meaning"
      ? details.meanings[choice.index]
      : choice.group === "family"
        ? details.family[choice.index]
        : details.synonyms[choice.index];
  const example = picked?.example ?? details.meanings[0]?.example;
  const button = (group: Choice["group"], index: number, label: React.ReactNode, name: string) => {
    const on = choice.group === group && choice.index === index;
    return (
      <button
        key={`${group}-${index}`}
        type="button"
        aria-pressed={on}
        aria-label={`Example for ${name}`}
        onClick={() => setChoice({ group, index })}
        className={chip}
      >
        {label}
      </button>
    );
  };

  return (
    <div className="mt-2 flex flex-col gap-4 rounded-2xl border border-line bg-paper/60 p-4">
      {example ? (
        <p aria-live="polite" className="text-lg leading-relaxed">
          <Sentence example={example} />
        </p>
      ) : null}
      <div className="grid gap-4 md:grid-cols-[2fr_1fr_1fr]">
        <Group title="Meanings">
          {details.meanings.map((m, i) =>
            button(
              "meaning",
              i,
              <span>
                <span className="mr-1.5 font-bold text-muted">{i + 1}</span>
                {m.definition}
              </span>,
              `meaning ${i + 1} of ${word}`
            )
          )}
        </Group>
        {details.family.length ? (
          <Group title="Word family">
            {details.family.map((f, i) =>
              button(
                "family",
                i,
                <span>
                  {f.word} <span className="text-xs text-muted">({posLabel(f.word, f.pos)})</span>
                </span>,
                f.word
              )
            )}
          </Group>
        ) : null}
        {details.synonyms.length ? (
          <Group title="Synonyms">{details.synonyms.map((s, i) => button("synonym", i, s.word, s.word))}</Group>
        ) : null}
      </div>
      <p className="text-xs text-muted">
        Example sentences by our AI; the meanings, word family and synonyms are from Wiktionary. Tap one to see it in a
        sentence.
      </p>
    </div>
  );
}
