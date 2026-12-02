import type { Metadata } from "next";
import { WritingCheck } from "../../components/writing-check";

export const metadata: Metadata = {
  title: "Writing check",
  description:
    "Write an English sentence and check its grammar and word choice, with a natural and an academic way to say it.",
};

/** The Writing check (ADR 0026), version 1: one sentence at a time. */
export default function WritingPage() {
  return (
    <div className="flex flex-col gap-8">
      <header className="flex flex-col gap-2">
        <p className="font-sans text-sm font-semibold uppercase tracking-wide text-accent">Writing</p>
        <h1 className="text-4xl font-extrabold tracking-tight sm:text-5xl">Check your sentence</h1>
        <p className="max-w-2xl text-muted">
          Write one English sentence. We&apos;ll find mistakes in grammar and word choice, explain each one, and show
          you a natural and an academic way to say it. Your sentence isn&apos;t saved.
        </p>
      </header>
      <WritingCheck />
    </div>
  );
}
