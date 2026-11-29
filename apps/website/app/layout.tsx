import type { Metadata } from "next";
import { Literata, Nunito } from "next/font/google";
import Link from "next/link";
import type { ReactNode } from "react";
import { siteUrl } from "../lib/env";
import { LEVELS } from "../lib/levels";
import "./globals.css";

// A rounded, friendly sans for the interface (SIL Open Font License); the lesson text keeps Literata.
const nunito = Nunito({ subsets: ["latin", "vietnamese"], variable: "--font-nunito", display: "swap" });
const literata = Literata({ subsets: ["latin"], variable: "--font-literata", display: "swap" });

export async function generateMetadata(): Promise<Metadata> {
  return {
    metadataBase: new URL(siteUrl()),
    title: { default: "English Skills: read, listen and learn words", template: "%s · English Skills" },
    description:
      "Short English lessons by level: read a text, learn its words in context, and check your understanding.",
    openGraph: { siteName: "English Skills", type: "website" },
  };
}

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${nunito.variable} ${literata.variable}`}>
      <body className="flex min-h-dvh flex-col font-sans text-ink antialiased">
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-surface focus:px-4 focus:py-2"
        >
          Skip to content
        </a>
        {/* A floating white bar: the logo tile, the sections, and the levels as small chips. */}
        <header className="px-4 pt-4">
          <nav
            aria-label="Main"
            className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-6 gap-y-3 rounded-3xl border border-line/70 bg-surface/85 px-4 py-3 shadow-soft backdrop-blur sm:px-5"
          >
            <Link href="/" className="flex items-center gap-2.5 text-xl font-extrabold tracking-tight text-ink">
              <span
                aria-hidden="true"
                className="grid size-10 place-items-center rounded-2xl bg-gradient-to-br from-accent to-accent-strong text-lg text-on-accent shadow-button"
              >
                📖
              </span>
              English Skills
            </Link>
            <ul className="flex flex-wrap items-center gap-x-1 gap-y-2 text-[0.95rem] font-bold">
              <li>
                <Link href="/reading" className="rounded-full px-4 py-2 hover:bg-accent-soft hover:text-accent">
                  Reading
                </Link>
              </li>
              <li>
                <Link href="/dictionary" className="rounded-full px-4 py-2 hover:bg-accent-soft hover:text-accent">
                  Dictionary
                </Link>
              </li>
              <li className="flex items-center gap-1 pl-1" aria-label="Levels">
                {LEVELS.map((level) => (
                  <Link
                    key={level}
                    href={`/levels/${level.toLowerCase()}`}
                    className="rounded-full px-2.5 py-1 text-sm text-muted hover:bg-accent-soft hover:text-accent"
                  >
                    {level}
                  </Link>
                ))}
              </li>
            </ul>
          </nav>
        </header>
        <main id="main" className="mx-auto w-full max-w-6xl flex-1 px-4 py-10 sm:py-12">
          {children}
        </main>
        <footer className="px-4 pb-6">
          <div className="mx-auto flex max-w-6xl flex-wrap items-baseline justify-between gap-x-6 gap-y-2 rounded-3xl bg-surface/60 px-5 py-5 text-sm text-muted">
            <p>Levels follow the CEFR scale and are our editors&apos; estimate of each lesson&apos;s difficulty.</p>
            <Link href="/credits" className="font-semibold underline underline-offset-2 hover:text-accent">
              Credits &amp; licences
            </Link>
          </div>
        </footer>
      </body>
    </html>
  );
}
