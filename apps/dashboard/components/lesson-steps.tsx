"use client";

import type { ReactNode } from "react";
import { STEPS, stepTitle, type StepId } from "../lib/lesson-steps";
import { StateChip, type SectionState } from "./editor-section";

export { isStep, STEPS, stepTitle, type StepId } from "../lib/lesson-steps";

/**
 * The row of steps above the lesson: each says where it stands; the current one is marked. It stays at the top of
 * the window while the step below scrolls (one scrolling row on a phone).
 */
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
    <nav
      aria-label="Lesson steps"
      className="sticky top-2 z-20 -mx-1 rounded-3xl border border-line/70 bg-surface/95 p-2 shadow-soft backdrop-blur"
    >
      <ol className="flex gap-2 overflow-x-auto sm:grid sm:grid-cols-5 sm:overflow-visible">
        {STEPS.map((step, i) => {
          const active = step.id === current;
          return (
            <li key={step.id} className="min-w-36 shrink-0 sm:min-w-0">
              <button
                type="button"
                aria-current={active ? "step" : undefined}
                disabled={locked && !active}
                title={locked && !active ? "Save the script first" : undefined}
                onClick={() => onStep(step.id)}
                className={`flex w-full flex-col items-start gap-1.5 rounded-2xl border px-3 py-2 text-left transition-colors ${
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
  nav,
  children,
}: {
  id: StepId;
  current: StepId;
  summary: string;
  state: SectionState;
  /** One line on what this step is for. */
  intro?: ReactNode;
  /** Back and Next (StepNav with `top`): right under the title, so moving on never needs a scroll down. */
  nav?: ReactNode;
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
      {nav}
      {intro ? <p className="text-sm text-muted">{intro}</p> : null}
      {children}
    </section>
  );
}

/** Back and Next of a step (at its top). Next can do something first (save the script) and only moves when that worked. */
export function StepNav({
  current,
  onStep,
  nextLabel,
  nextDisabled = false,
  onNext,
  top = false,
}: {
  current: StepId;
  onStep: (id: StepId) => void;
  /** Overrides Next's label ("Save and continue"). */
  nextLabel?: string;
  nextDisabled?: boolean;
  /** Work to do before moving on (save the script); moves only when it returns true. */
  onNext?: () => Promise<boolean>;
  /** Placed above the step's content (Script), so it gets a line under it instead of over it. */
  top?: boolean;
}) {
  const index = STEPS.findIndex((s) => s.id === current);
  const before = STEPS[index - 1];
  const after = STEPS[index + 1];
  const button = "rounded-full px-5 py-2 font-semibold disabled:opacity-50";
  return (
    <div className={`flex flex-wrap items-center gap-3 border-line ${top ? "border-b pb-4" : "border-t pt-4"}`}>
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
