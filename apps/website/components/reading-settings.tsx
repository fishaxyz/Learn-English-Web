"use client";

import { useEffect, useId, useRef, type RefObject } from "react";
import {
  DISPLAY_LABEL,
  FOLLOW_LABEL,
  TRANSLATION_COLORS,
  TRANSLATION_LANGUAGES,
  useReadingPrefs,
  type DisplayMode,
  type FollowAlong,
} from "../lib/reading-prefs";
import { languageName } from "../lib/languages";

const heading = "text-xs font-semibold uppercase tracking-wider text-muted";

function Choices<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: Record<T, string>;
  value: T;
  onChange: (next: T) => void;
}) {
  const id = useId();
  return (
    <div className="flex flex-col gap-2">
      <p id={id} className={heading}>
        {label}
      </p>
      <div role="radiogroup" aria-labelledby={id} className="flex flex-col gap-1">
        {(Object.keys(options) as T[]).map((o) => (
          <button
            key={o}
            type="button"
            role="radio"
            aria-checked={value === o}
            onClick={() => onChange(o)}
            className="rounded-xl bg-paper px-3 py-2 text-left text-sm font-medium text-ink hover:bg-accent-soft aria-checked:bg-accent aria-checked:text-on-accent"
          >
            {options[o]}
          </button>
        ))}
      </div>
    </div>
  );
}

/** The sentence translations' text colour: a few swatches, any colour, or back to the default (#1f4e8c). */
function TranslationColor() {
  const [prefs, update] = useReadingPrefs();
  const id = useId();
  const current = prefs.translationColor ?? TRANSLATION_COLORS[0];
  return (
    <div className="flex flex-col gap-2">
      <p id={id} className={heading}>
        Translation colour
      </p>
      <div role="radiogroup" aria-labelledby={id} className="flex flex-wrap items-center gap-1.5">
        {TRANSLATION_COLORS.map((c) => (
          <button
            key={c}
            type="button"
            role="radio"
            aria-checked={current.toLowerCase() === c}
            aria-label={c}
            title={c}
            onClick={() => update({ translationColor: c === TRANSLATION_COLORS[0] ? null : c })}
            style={{ backgroundColor: c }}
            className="size-7 rounded-full ring-offset-2 ring-offset-surface aria-checked:ring-2 aria-checked:ring-ink"
          />
        ))}
        <label
          title="Any colour"
          className="relative flex size-7 cursor-pointer items-center justify-center overflow-hidden rounded-full border border-line bg-paper text-xs"
        >
          <span aria-hidden="true">🎨</span>
          <input
            type="color"
            aria-label="Any translation colour"
            value={current}
            onChange={(e) => update({ translationColor: e.target.value })}
            className="absolute inset-0 cursor-pointer opacity-0"
          />
        </label>
      </div>
      <p className="flex items-center gap-2 text-sm">
        <span style={{ color: current }} className="font-semibold">
          Bản dịch · {current}
        </span>
        {prefs.translationColor ? (
          <button
            type="button"
            onClick={() => update({ translationColor: null })}
            className="text-xs text-muted underline hover:text-ink"
          >
            Reset
          </button>
        ) : null}
      </p>
    </div>
  );
}

/** An on/off switch with its label. */
export function Switch({ label, on, onChange }: { label: string; on: boolean; onChange: (on: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      onClick={() => onChange(!on)}
      className="group flex items-center justify-between gap-3 text-left text-sm font-medium text-ink"
    >
      {label}
      <span className="relative h-6 w-11 shrink-0 rounded-full bg-line transition-colors group-aria-checked:bg-accent">
        <span className="absolute top-0.5 left-0.5 size-5 rounded-full bg-surface shadow transition-transform group-aria-checked:translate-x-5" />
      </span>
    </button>
  );
}

/**
 * Every reading setting, as the floating Reading settings panel shows them: side by side in three columns on wide
 * screens (the translation, its colour, listening), one under another on phones.
 */
export function ReadingSettingsControls() {
  const [prefs, update] = useReadingPrefs();
  const languageId = useId();
  const column = "flex flex-col gap-5 py-5 first:pt-0 last:pb-0 sm:py-0 md:px-6 md:first:pl-0 md:last:pr-0";
  return (
    <div className="grid divide-y divide-line sm:grid-cols-2 sm:gap-x-6 sm:gap-y-6 sm:divide-y-0 md:grid-cols-3 md:gap-x-0 md:divide-x">
      <div className={`${column} sm:row-span-2 md:row-span-1`}>
        <div className="flex flex-col gap-2">
          <label htmlFor={languageId} className={heading}>
            Translation language
          </label>
          <select
            id={languageId}
            value={prefs.language}
            onChange={(e) => update({ language: e.target.value })}
            className="cursor-pointer rounded-xl border border-line bg-surface px-3 py-2 text-sm"
          >
            {TRANSLATION_LANGUAGES.map((l) => (
              <option key={l} value={l}>
                {languageName(l)}
              </option>
            ))}
          </select>
        </div>
        <Choices<DisplayMode>
          label="Display mode"
          options={DISPLAY_LABEL}
          value={prefs.display}
          onChange={(display) => update({ display, translate: true, shadowing: false })}
        />
      </div>
      <div className={column}>
        <TranslationColor />
      </div>
      <div className={column}>
        <Choices<FollowAlong>
          label="Highlight while listening"
          options={FOLLOW_LABEL}
          value={prefs.follow}
          onChange={(follow) => update({ follow })}
        />
        <Switch
          label="Auto-scroll while listening"
          on={prefs.autoScroll}
          onChange={(autoScroll) => update({ autoScroll })}
        />
      </div>
    </div>
  );
}

/**
 * Reading settings as a floating panel, opened by the ⚙️ button in the lesson's top bar, so the lesson text has the
 * whole page. It's a modal (the browser's own dialog: focus stays inside, Esc closes it) with a light backdrop, so
 * changes such as the translation colour show on the text behind it straight away. On wide screens it's a wide panel,
 * its settings side by side, centred just under the lesson's top bar; on phones it rises from the bottom of the
 * screen. A click outside closes it.
 */
export function ReadingSettingsDialog({
  open,
  onClose,
  anchor,
}: {
  open: boolean;
  onClose: () => void;
  /** The button that opens it: the panel lines up under it, and focus goes back to it on closing. */
  anchor: RefObject<HTMLElement | null>;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const d = dialog.current;
    if (!d) return;
    /** Puts the panel just under its button's bar (wide screens; phones use the bottom of the screen). */
    const place = () => {
      const r = anchor.current?.getBoundingClientRect();
      if (!r) return;
      d.style.setProperty("--settings-top", `${Math.round(r.bottom + 8)}px`);
    };
    if (open && !d.open) {
      place();
      d.showModal();
    } else if (!open && d.open) {
      d.close();
    }
    if (!open) return;
    // Follows its button when the window is resized or the page scrolls under the sticky top bar.
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, { passive: true });
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place);
    };
  }, [open, anchor]);

  return (
    <dialog
      ref={dialog}
      id="reading-settings-dialog"
      aria-labelledby={titleId}
      // Esc: the dialog closes itself; the page hears it so its state follows.
      onClose={() => {
        onClose();
        anchor.current?.focus();
      }}
      // A click on the backdrop (outside the panel) closes it.
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-x-0 top-auto bottom-0 m-0 max-h-[80dvh] w-full max-w-none overflow-y-auto rounded-t-3xl border border-line/70 bg-surface p-0 font-sans text-ink shadow-2xl backdrop:bg-ink/15 sm:inset-x-0 sm:top-[var(--settings-top,5rem)] sm:bottom-auto sm:mx-auto sm:max-h-[calc(100dvh-var(--settings-top,5rem)-1rem)] sm:w-[min(56rem,calc(100vw-2rem))] sm:rounded-3xl"
    >
      <div className="flex flex-col gap-4 p-5">
        <div className="flex items-center justify-between gap-3">
          <h2 id={titleId} className="text-lg font-semibold">
            Reading settings
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close reading settings"
            className="grid size-9 place-items-center rounded-full text-muted hover:bg-paper hover:text-ink focus-visible:outline-2 focus-visible:outline-accent"
          >
            <span aria-hidden="true">✕</span>
          </button>
        </div>
        <ReadingSettingsControls />
      </div>
    </dialog>
  );
}
