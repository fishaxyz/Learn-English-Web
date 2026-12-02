"use client";

import { useEffect, useRef } from "react";
import { setTheme, THEMES, useTheme } from "./theme";

/** The header's theme button (website and dashboard): a small menu of the site's looks, each with its colours. */
export function ThemePicker() {
  const theme = useTheme();
  const menu = useRef<HTMLDetailsElement>(null);
  // Closes on a click elsewhere, or Escape.
  useEffect(() => {
    const close = (e: MouseEvent | KeyboardEvent) => {
      const m = menu.current;
      if (!m?.open) return;
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !m.contains(e.target as Node)) m.open = false;
    };
    document.addEventListener("click", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("click", close);
      document.removeEventListener("keydown", close);
    };
  }, []);
  return (
    <details ref={menu} className="relative">
      <summary
        aria-label="Theme"
        title="Theme"
        className="flex cursor-pointer list-none items-center gap-1.5 rounded-full px-3 py-2 font-bold hover:bg-accent-soft hover:text-accent [&::-webkit-details-marker]:hidden"
      >
        <span aria-hidden="true">🎨</span>
        <span className="hidden sm:inline">Theme</span>
      </summary>
      <div
        role="group"
        aria-label="Choose a theme"
        className="absolute right-0 z-50 mt-2 flex w-64 flex-col gap-1 rounded-3xl border border-line/70 bg-surface p-2 shadow-lift"
      >
        {THEMES.map((t) => (
          <button
            key={t.id}
            type="button"
            aria-pressed={theme === t.id}
            onClick={() => {
              setTheme(t.id);
              if (menu.current) menu.current.open = false;
            }}
            className="flex items-center gap-3 rounded-2xl px-3 py-2.5 text-left hover:bg-paper aria-pressed:bg-accent-soft"
          >
            <span aria-hidden="true" className="flex -space-x-1.5">
              {t.swatches.map((c) => (
                <span key={c} className="size-5 rounded-full border-2 border-surface" style={{ backgroundColor: c }} />
              ))}
            </span>
            <span className="flex flex-1 flex-col">
              <span className="font-bold">{t.name}</span>
              <span className="text-xs text-muted">{t.note}</span>
            </span>
            {theme === t.id ? (
              <span aria-hidden="true" className="font-bold text-accent">
                ✓
              </span>
            ) : null}
          </button>
        ))}
      </div>
    </details>
  );
}
