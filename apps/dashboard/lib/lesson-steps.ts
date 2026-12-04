/**
 * Making a reading, one step at a time (ADR 0030): the script (from a file or typed), the vocabulary (a sheet or the
 * AI's suggestions, which an owner or admin approves), the question bank, then Publish, where the voice-over is made
 * last, just before publishing. Every step stays mounted while another is shown, so unsaved text and players keep
 * their state.
 */
export const STEPS = [
  { id: "script", title: "Script", tint: "bg-pink" },
  { id: "vocabulary", title: "Vocabulary", tint: "bg-sun" },
  { id: "questions", title: "Question bank", tint: "bg-good-soft" },
  { id: "publish", title: "Publish", tint: "bg-pink" },
] as const;
export type StepId = (typeof STEPS)[number]["id"];

export const isStep = (value: unknown): value is StepId => STEPS.some((s) => s.id === value);
/** A step from the address; the old Voice-over step (`?step=voice`) is now part of Publish. */
export const stepFromAddress = (value: unknown): StepId | null =>
  value === "voice" ? "publish" : isStep(value) ? value : null;
export const stepTitle = (id: StepId) => STEPS.find((s) => s.id === id)?.title ?? id;
