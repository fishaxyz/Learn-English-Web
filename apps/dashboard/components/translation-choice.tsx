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
 * The Script step's Translation choice (ADR 0034, 0035): which languages the reading is translated into. "Apply"
 * starts the work on the saved script, step by step: each language's translation, then Analysis Mode, then each
 * language's chunk-by-chunk translation.
 */
export function TranslationChoice({
  value,
  onChange,
  editable,
  onApply,
  applying = false,
  changed = false,
  applyBlocked = null,
  applyNote,
  message,
  children,
}: {
  value: string[];
  onChange: (locales: string[]) => void;
  editable: boolean;
  /** Starts the work (an existing lesson); without it (a new one), Apply comes once the lesson is saved. */
  onApply?: () => void;
  applying?: boolean;
  /** The choice differs from the one last applied. */
  changed?: boolean;
  /** Why Apply can't be pressed yet (a new lesson without a title, say). */
  applyBlocked?: string | null;
  /** A line beside Apply. */
  applyNote?: string;
  message?: string | null;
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
          Choose the languages learners can read this lesson in, then press <strong>Apply</strong>. It runs by itself,
          step by step: each language&apos;s translation, then the grammar colours (Analysis Mode), then each
          language&apos;s chunk-by-chunk translation, with a short pause after each so the computer can rest.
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
      {onApply ? (
        editable ? (
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={onApply}
              disabled={applying || !!applyBlocked}
              title={applyBlocked ?? undefined}
              className="rounded-full bg-accent px-5 py-2 font-semibold text-on-accent hover:bg-accent-strong disabled:opacity-50"
            >
              {applying ? "Applying…" : "Apply"}
            </button>
            {changed ? <span className="text-sm text-muted">Changed: press Apply to make them.</span> : null}
            {applyBlocked ? (
              <span className="text-sm text-muted">{applyBlocked}</span>
            ) : applyNote ? (
              <span className="text-sm text-muted">{applyNote}</span>
            ) : null}
          </div>
        ) : null
      ) : (
        <p className="text-sm text-muted">Once the lesson is saved, press Apply in its Script step to make them.</p>
      )}
      {message ? (
        <p role="alert" className="text-sm text-bad">
          {message}
        </p>
      ) : null}
      {children}
    </section>
  );
}
