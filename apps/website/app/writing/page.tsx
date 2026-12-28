import type { Metadata } from "next";
import { WritingCheck, type WritingMode } from "../../components/writing-check";

export const metadata: Metadata = {
  title: "Writing check",
  description:
    "Answer a question or write freely in English: check grammar and word choice, see if you answered the question, and get a natural and an academic version.",
  alternates: { canonical: "/writing" },
};

/** The Writing check (ADR 0026): answer a question (a few sentences), or free writing (one sentence). */
export default async function WritingPage({ searchParams }: { searchParams: Promise<{ mode?: string }> }) {
  const { mode } = await searchParams;
  const initialMode: WritingMode = mode === "free" || mode === "build" ? mode : "question";
  return (
    <div className="flex flex-col gap-8">
      <header className="flex flex-col gap-2">
        <p className="font-sans text-sm font-semibold uppercase tracking-wide text-accent">Writing</p>
        <h1 className="text-4xl font-extrabold tracking-tight sm:text-5xl">Practise your writing</h1>
        <p className="max-w-2xl text-muted">
          Answer a question, write freely, or build full sentences from key words. We&apos;ll find mistakes in grammar
          and word choice, explain each one, and show you a natural and an academic way to say it. Your writing
          isn&apos;t saved.
        </p>
      </header>
      <WritingCheck initialMode={initialMode} />
    </div>
  );
}
