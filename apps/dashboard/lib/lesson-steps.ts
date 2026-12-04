/**
 * Making a reading, one step at a time (ADR 0030): the script (from a file or typed), the vocabulary (a sheet an
 * owner or admin approves), the question bank, the voice-over, then publishing. Every step stays mounted while
 * another is shown, so unsaved text and players keep their state.
 */
export const STEPS = [
  { id: "script", title: "Script", tint: "bg-pink" },
  { id: "vocabulary", title: "Vocabulary", tint: "bg-sun" },
  { id: "questions", title: "Question bank", tint: "bg-good-soft" },
  { id: "voice", title: "Voice-over", tint: "bg-sky" },
  { id: "publish", title: "Publish", tint: "bg-pink" },
] as const;
export type StepId = (typeof STEPS)[number]["id"];

export const isStep = (value: unknown): value is StepId => STEPS.some((s) => s.id === value);
export const stepTitle = (id: StepId) => STEPS.find((s) => s.id === id)?.title ?? id;
