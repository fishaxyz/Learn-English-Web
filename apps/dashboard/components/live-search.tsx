"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";

/** How long typing pauses before the results follow. */
const PAUSE_MS = 250;

/**
 * A search box whose results follow the typing (no Search button): after a short pause it puts `?q=` on `path`,
 * keeping that page's other parameters (the site, filters), and moves there if the editor is elsewhere. Enter does
 * the same at once.
 */
export function LiveSearch({
  path,
  id,
  label,
  placeholder,
  className,
  inputClassName,
  icon,
}: {
  /** The page whose results it shows (`/lessons`, `/words`). */
  path: string;
  id: string;
  label: string;
  placeholder: string;
  className?: string;
  inputClassName?: string;
  icon?: ReactNode;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const here = pathname === path;
  const q = here ? (params.get("q") ?? "") : "";
  const [value, setValue] = useState(q);
  const typed = useRef(false);

  // Follow the address when something else changes it (another search box, a link, Back).
  const [seen, setSeen] = useState(q);
  if (q !== seen) {
    setSeen(q);
    setValue(q);
  }

  function go(text: string) {
    const next = new URLSearchParams(here ? params : undefined);
    if (!here && params.get("site")) next.set("site", params.get("site") ?? "");
    if (text.trim()) next.set("q", text.trim());
    else next.delete("q");
    const query = next.toString();
    const url = query ? `${path}?${query}` : path;
    if (here) router.replace(url, { scroll: false });
    else router.push(url);
  }

  useEffect(() => {
    if (!typed.current || value.trim() === q) return;
    const timer = setTimeout(() => go(value), PAUSE_MS);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  return (
    <form
      role="search"
      className={className}
      onSubmit={(e) => {
        e.preventDefault();
        go(value);
      }}
    >
      {icon}
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <input
        id={id}
        name="q"
        type="search"
        value={value}
        onChange={(e) => {
          typed.current = true;
          setValue(e.target.value);
        }}
        placeholder={placeholder}
        autoComplete="off"
        className={inputClassName}
      />
    </form>
  );
}
