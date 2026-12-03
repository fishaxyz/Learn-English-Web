# ADR 0028: Rests for the local AI

- Status: accepted
- Date: 2026-12-04

## Context

The local language model (Qwen3-14B, ADR 0007) runs on this Mac's CPU. The worker already runs one job at a time,
but a batch in the Writing Bank (ADR 0027), for example sample answers for 30 questions, keeps the CPU at full load
for half an hour or more, and the Mac gets hot. The owner asked for the work to come in chunks with pauses between.

## Decision

- **Bursts and rests in the worker.** After `WORKER_AI_CHUNK` AI jobs in a row (5 here), the worker takes no AI
  jobs for `WORKER_AI_REST_SECONDS` (300 here). Everything stays queued in order; nothing is lost or re-ordered, and
  every AI job counts (questions, hints, samples, translations, vocabulary and question suggestions), not only
  batches. Jobs that don't use the AI (voice-overs, finding a lesson's words) carry on during a rest.
- **Only sustained work rests.** The count starts again whenever the queue runs empty, so a single request after a
  quiet spell never waits for a rest it didn't cause.
- **The dashboard says so.** The worker reports when the AI carries on (`reportWorkerRest`, worker only); the API
  keeps it in memory (a status; the worker reports it again every minute while resting, in case the API restarted)
  and the Writing Bank shows "⏸ The local AI is resting so your computer can cool down… carries on at 14:32", with
  waiting rows marked "⏸ Waiting".
- **Fewer threads.** The local AI is started with `-t 4` instead of `-t 8` (this M2 Max has 8 performance cores): each
  job is somewhat slower, but the Mac runs cooler even during a burst.
- `WORKER_AI_CHUNK=0` turns rests off: for a GPU server in production, and for the browser tests (`pnpm e2e:stack`).

## Consequences

- A batch takes about twice as long here (5 minutes of work, 5 of rest, for samples), in exchange for a cooler Mac.
- The rest is a fixed time, not a measured temperature: macOS doesn't give the CPU temperature to an app without
  administrator rights.
