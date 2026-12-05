import type { ExerciseSetViewFragment } from "@english/graphql";

// Question numbers as an IELTS paper counts them. Kept out of exercises.tsx (a client component), so server pages can
// work out each set's first number too.

type Question = ExerciseSetViewFragment["questions"][number];
type Segments = { gapId?: string }[];

/** How many numbers a question takes on the paper: one per matching item, gap or letter to choose. */
export function marksOf(q: Question): number {
  switch (q.__typename) {
    case "MatchingQuestion":
      return Math.max(1, q.items.length);
    case "CompletionQuestion":
    case "GapFillQuestion":
      return Math.max(1, (q.segments as Segments).filter((x) => x.gapId).length);
    case "MultipleChoiceQuestion":
      return Math.max(1, q.choose);
    default:
      return 1;
  }
}

/**
 * Each set's first number on the paper (1, then on from the set before), for sentence completion's numbered lines.
 * Other question types keep their own numbering.
 */
export function questionStarts(sets: { questions: Question[] }[]): number[] {
  let next = 1;
  return sets.map((set) => {
    const start = next;
    next += set.questions.reduce((n, q) => n + marksOf(q), 0);
    return start;
  });
}
