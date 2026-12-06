import type { Metadata } from "next";
import { SpeakingPractice } from "../../components/speaking-practice";

export const metadata: Metadata = {
  title: "Speaking practice",
  description:
    "Practise speaking English: get a question at your level, plan your answer, then compare it with a natural and an academic sample answer.",
  alternates: { canonical: "/speaking" },
};

/** Speaking (ADR 0042): approved questions by level and part, with a natural and an academic sample answer. */
export default function SpeakingPage() {
  return (
    <div className="flex flex-col gap-8">
      <header className="flex flex-col gap-2">
        <p className="font-sans text-sm font-semibold uppercase tracking-wide text-accent">Speaking</p>
        <h1 className="text-4xl font-extrabold tracking-tight sm:text-5xl">Practise your speaking</h1>
        <p className="max-w-2xl text-muted">
          Choose your level and a kind of question. Think about your answer and say it out loud, then compare it with
          two sample answers: a natural, everyday one and a more academic one. You can listen to both.
        </p>
      </header>
      <SpeakingPractice />
    </div>
  );
}
