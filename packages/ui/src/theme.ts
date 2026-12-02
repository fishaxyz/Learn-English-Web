"use client";

import { useSyncExternalStore } from "react";
import { THEME_KEY } from "./theme-script";

/**
 * The site's themes: "lavender" (the default) and "planner" (a digital notebook). The choice is a per-browser
 * convenience, kept in localStorage and set as `data-theme` on <html> (before the first paint, by THEME_SCRIPT in
 * theme-script.ts).
 */
export const THEMES = [
  { id: "lavender", name: "Lavender", note: "Light and airy", swatches: ["#7357f6", "#efeaff", "#ffe8ee", "#e2f6ea"] },
  {
    id: "planner",
    name: "Planner",
    note: "Like a cosy notebook",
    swatches: ["#2f4f7f", "#f6e4a6", "#c9dcec", "#efe6d6"],
  },
] as const;
export type ThemeId = (typeof THEMES)[number]["id"];

const EVENT = "learn-english-web:theme";

const current = (): ThemeId => (document.documentElement.dataset["theme"] === "planner" ? "planner" : "lavender");

export function setTheme(theme: ThemeId) {
  if (theme === "lavender") delete document.documentElement.dataset["theme"];
  else document.documentElement.dataset["theme"] = theme;
  try {
    localStorage.setItem(THEME_KEY, theme);
  } catch {
    // Storage blocked (private mode): the theme still applies to this page.
  }
  window.dispatchEvent(new Event(EVENT));
}

const subscribe = (onChange: () => void) => {
  window.addEventListener(EVENT, onChange);
  return () => window.removeEventListener(EVENT, onChange);
};

/** The theme in use (the server renders the default; the browser knows the saved one). */
export function useTheme(): ThemeId {
  return useSyncExternalStore(subscribe, current, () => "lavender");
}
