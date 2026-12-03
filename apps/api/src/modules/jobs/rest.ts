/**
 * When the worker is resting between bursts of local AI work so the Mac can cool down (ADR 0028). The worker reports
 * it; the dashboard shows it. Kept in the API's memory only: it's a status, and the worker reports again after a
 * restart of either side. At most an hour ahead, so a bad report can't hide the AI for long.
 */
export type WorkerRest = {
  /** The time the AI carries on, or null when it isn't resting. */
  until: () => Date | null;
  set: (until: Date | null) => void;
};

export const MAX_REST_MS = 60 * 60 * 1000;

export function createWorkerRest(now: () => number = Date.now): WorkerRest {
  let until: Date | null = null;
  return {
    until: () => (until && until.getTime() > now() ? until : null),
    set: (next) => {
      until = next && next.getTime() > now() ? new Date(Math.min(next.getTime(), now() + MAX_REST_MS)) : null;
    },
  };
}
