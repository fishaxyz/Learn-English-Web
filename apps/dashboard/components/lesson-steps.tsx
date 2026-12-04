"use client";

import type { ReactNode } from "react";
import { STEPS, stepTitle, type StepId } from "../lib/lesson-steps";
import { StateChip, type SectionState } from "./editor-section";

export { isStep, STEPS, stepTitle, type StepId } from "../lib/lesson-steps";

/** The row of steps above the lesson: each says where it stands; the current one is marked. */
export function LessonStepper({
  current,
  states,
  onStep,
  locked = false,
}: {
  current: StepId;
  states: Record<StepId, SectionState>;
  onStep: (id: StepId) => void;
  /** A lesson not saved yet: the later steps open once the script is saved. */
  locked?: boolean;
}) {
  return (
    <nav aria-label="Lesson steps">
      <ol className="grid gap-2 sm:grid-cols-5">
        {STEPS.map((step, i) => {
          const active = step.id === current;
          return (
            <li key={step.id}>
              <button
                type="button"
                aria-current={active ? "step" : undefined}
                disabled={locked && !active}
                title={locked && !active ? "Save the script first" : undefined}
                onClick={() => onStep(step.id)}
                className={`flex w-full flex-col items-start gap-1.5 rounded-2xl border p-3 text-left transition-colors ${
                  active
                    ? "border-accent bg-surface shadow-sm"
                    : "border-line bg-paper hover:border-accent disabled:opacity-60 disabled:hover:border-line"
                }`}
              >
                <span className="flex items-center gap-2">
                  <span
                    aria-hidden="true"
                    className={`grid size-6 place-items-center rounded-full text-xs font-bold text-on-pastel ${step.tint}`}
                  >
                    {i + 1}
                  </span>
                  <span className={`text-sm ${active ? "font-bold" : "font-semibold"}`}>{step.title}</span>
                </span>
                <StateChip state={states[step.id]} />
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

/** One step's content: its title, where it stands, and what to do; hidden (still mounted) when it isn't current. */
export function StepPanel({
  id,
  current,
  summary,
  state,
  intro,
  children,
}: {
  id: StepId;
  current: StepId;
  summary: string;
  state: SectionState;
  /** One line on what this step is for. */
  intro?: ReactNode;
  children: ReactNode;
}) {
  const index = STEPS.findIndex((s) => s.id === id);
  return (
    <section
      id={id}
      aria-labelledby={`${id}-title`}
      hidden={id !== current}
      className="flex flex-col gap-4 rounded-3xl border border-line bg-surface p-5"
    >
      <header className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <h2 id={`${id}-title`} className="text-xl font-bold">
          <span className="text-muted">Step {index + 1} · </span>
          {stepTitle(id)}
        </h2>
        <StateChip state={state} />
        <span className="w-full text-sm text-muted">{summary}</span>
      </header>
      {intro ? <p className="text-sm text-muted">{intro}</p> : null}
      {children}
    </section>
  );
}

/** Back and Next under a step. Next can do something first (save the script) and only moves when that worked. */
export function StepNav({
  current,
  onStep,
  nextLabel,
  nextDisabled = false,
  onNext,
}: {
  current: StepId;
  onStep: (id: StepId) => void;
  /** Overrides Next's label ("Save and continue"). */
  nextLabel?: string;
  nextDisabled?: boolean;
  /** Work to do before moving on (save the script); moves only when it returns true. */
  onNext?: () => Promise<boolean>;
}) {
  const index = STEPS.findIndex((s) => s.id === current);
  const before = STEPS[index - 1];
  const after = STEPS[index + 1];
  const button = "rounded-full px-5 py-2 font-semibold disabled:opacity-50";
  return (
    <div className="flex flex-wrap items-center gap-3 border-t border-line pt-4">
      {before ? (
        <button
          type="button"
          onClick={() => onStep(before.id)}
          className={`${button} border border-line hover:border-accent`}
        >
          ← Back: {before.title}
        </button>
      ) : null}
      {after ? (
        <button
          type="button"
          disabled={nextDisabled}
          onClick={async () => {
            if (!onNext || (await onNext())) onStep(after.id);
          }}
          className={`${button} ml-auto bg-accent text-on-accent hover:bg-accent-strong`}
        >
          {nextLabel ?? `Next: ${after.title}`} →
        </button>
      ) : null}
    </div>
  );
}
