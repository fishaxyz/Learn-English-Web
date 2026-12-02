import Link from "next/link";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { ThemePicker } from "@english/ui";
import { auth } from "../../auth";

/**
 * * Developer pages (the Architecture Control Center, ADR 0025) fill the whole window: no CMS sidebar, just a slim top
 * bar with the way back. Each page still checks the editor's role itself.
 */
export default async function DeveloperLayout({ children }: { children: ReactNode }) {
  if (!(await auth())) redirect("/sign-in");
  return (
    <div className="flex min-h-dvh w-full flex-col gap-4 p-3 sm:p-4">
      <header className="flex items-center gap-3 rounded-3xl border border-line/70 bg-surface px-4 py-2.5 shadow-soft">
        <Link
          href="/"
          className="flex items-center gap-2.5 rounded-full pr-3 font-extrabold tracking-tight hover:text-accent focus-visible:outline-2 focus-visible:outline-accent"
        >
          <span
            aria-hidden="true"
            className="grid size-9 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-accent to-accent-strong text-on-accent shadow-button"
          >
            📖
          </span>
          English Skills
        </Link>
        <Link
          href="/"
          className="rounded-full border border-line px-3 py-1.5 text-sm font-semibold hover:border-accent hover:text-accent"
        >
          ← Back to the dashboard
        </Link>
        <div className="ml-auto">
          <ThemePicker />
        </div>
      </header>
      <main id="main" className="min-w-0 px-1 pb-8">
        {children}
      </main>
    </div>
  );
}
