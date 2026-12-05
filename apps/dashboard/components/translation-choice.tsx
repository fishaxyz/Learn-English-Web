"use client";

/** The languages a reading can be translated into, in their usual order (ADR 0034). */
export const TRANSLATION_LANGUAGES = [
  { locale: "vi", name: "Vietnamese", own: "Tiếng Việt" },
  { locale: "fr", name: "French", own: "Français" },
  { locale: "de", name: "German", own: "Deutsch" },
] as const;

export const languageName = (locale: string | null | undefined) =>
  TRANSLATION_LANGUAGES.find((l) => l.locale === locale)?.name ?? locale ?? "";

/** Keeps the chosen languages in the usual order. */
const ordered = (locales: string[]) =>
  TRANSLATION_LANGUAGES.map((l) => l.locale).filter((l) => locales.includes(l)) as string[];

/**
 * The Script step's Translation choice (ADR 0034): which languages the reading is translated into. Saving the script
 * makes them automatically, after Analysis Mode, one step at a time.
 */
export function TranslationChoice({
  value,
  onChange,
  editable,
  children,
}: {
  value: string[];
  onChange: (locales: string[]) => void;
  editable: boolean;
  /** Under the choice: how far the work has got (an existing lesson). */
  children?: React.ReactNode;
}) {
  return (
    <section
      id="translation-choice"
      aria-labelledby="translation-choice-title"
      className="flex flex-col gap-3 rounded-2xl border border-line bg-paper p-4"
    >
      <header className="flex flex-col gap-1">
        <h3 id="translation-choice-title" className="text-lg font-bold">
          <span aria-hidden="true">🌐 </span>Translation
        </h3>
        <p className="text-sm text-muted">
          Choose the languages learners can read this lesson in. When you save the script, the grammar colours (Analysis
          Mode) are made first, then each language&apos;s translation, then its chunk-by-chunk translation: one step at
          a time, with a short pause after each so the computer can rest.
        </p>
      </header>
      <fieldset className="flex flex-wrap gap-2" disabled={!editable}>
        <legend className="sr-only">Translation languages</legend>
        {TRANSLATION_LANGUAGES.map((l) => {
          const on = value.includes(l.locale);
          return (
            <label
              key={l.locale}
              className={`flex cursor-pointer items-center gap-2 rounded-full border px-4 py-2 text-sm font-semibold ${
                on ? "border-accent bg-accent-soft" : "border-line bg-surface hover:border-accent"
              }`}
            >
              <input
                type="checkbox"
                checked={on}
                onChange={(e) =>
                  onChange(ordered(e.target.checked ? [...value, l.locale] : value.filter((x) => x !== l.locale)))
                }
                className="size-4"
              />
              {l.name} <span className="font-normal text-muted">({l.own})</span>
            </label>
          );
        })}
      </fieldset>
      {!value.length ? <p className="text-sm text-muted">No translation: only the grammar colours are made.</p> : null}
      {children}
    </section>
  );
}
