"use client";

import { useEffect, useRef, useState } from "react";

type State =
  | { kind: "idle" }
  | { kind: "asking" }
  | { kind: "recording" }
  | { kind: "done"; url: string; seconds: number }
  | { kind: "error"; message: string };

const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

/**
 * Record your answer (ADR 0042, update): the learner records themselves with the browser's microphone and listens
 * back. The recording never leaves the browser: it isn't uploaded or kept, and is gone when they leave the question.
 * It stops by itself after `maxSeconds`.
 */
export function RecordAnswer({ maxSeconds }: { maxSeconds: number }) {
  const [state, setState] = useState<State>({ kind: "idle" });
  const [seconds, setSeconds] = useState(0);
  const recorder = useRef<MediaRecorder | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const url = useRef<string | null>(null);
  const elapsed = useRef(0);

  const release = () => {
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
  };
  const forget = () => {
    if (url.current) URL.revokeObjectURL(url.current);
    url.current = null;
  };

  // The timer while recording, and stopping at the limit.
  const recording = state.kind === "recording";
  useEffect(() => {
    if (!recording) return;
    const timer = setInterval(() => {
      elapsed.current += 1;
      setSeconds(elapsed.current);
      if (elapsed.current >= maxSeconds && recorder.current?.state === "recording") recorder.current.stop();
    }, 1000);
    return () => clearInterval(timer);
  }, [recording, maxSeconds]);

  // Leaving the question: stop the microphone and drop the recording.
  useEffect(
    () => () => {
      if (recorder.current?.state === "recording") recorder.current.stop();
      release();
      forget();
    },
    []
  );

  const begin = async () => {
    if (typeof window === "undefined" || !navigator.mediaDevices?.getUserMedia || !("MediaRecorder" in window)) {
      return setState({ kind: "error", message: "This browser can't record. Try Chrome, Edge, Firefox or Safari." });
    }
    setState({ kind: "asking" });
    forget();
    try {
      const mic = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.current = mic;
      const rec = new MediaRecorder(mic);
      const chunks: Blob[] = [];
      rec.ondataavailable = (e) => {
        if (e.data.size) chunks.push(e.data);
      };
      rec.onstop = () => {
        release();
        const blob = new Blob(chunks, { type: rec.mimeType || "audio/webm" });
        url.current = URL.createObjectURL(blob);
        setState({ kind: "done", url: url.current, seconds: elapsed.current });
      };
      recorder.current = rec;
      elapsed.current = 0;
      setSeconds(0);
      rec.start();
      setState({ kind: "recording" });
    } catch (error) {
      release();
      const name = error instanceof DOMException ? error.name : "";
      setState({
        kind: "error",
        message:
          name === "NotAllowedError" || name === "SecurityError"
            ? "The microphone is blocked. Allow it for this site in your browser, then try again."
            : name === "NotFoundError"
              ? "No microphone was found. Plug one in, then try again."
              : "The microphone couldn't start. Try again.",
      });
    }
  };
  const stop = () => {
    if (recorder.current?.state === "recording") recorder.current.stop();
  };

  const primary =
    "rounded-full bg-accent px-5 py-2 font-semibold text-on-accent hover:bg-accent-strong disabled:opacity-60";
  const secondary =
    "rounded-full border border-line bg-surface px-4 py-1.5 text-sm font-semibold hover:border-accent disabled:opacity-60";

  return (
    <section
      aria-label="Record your answer"
      className="flex flex-col gap-3 rounded-2xl border border-dashed border-line bg-paper px-4 py-3"
    >
      <div className="flex flex-wrap items-center gap-3">
        {state.kind === "recording" ? (
          <>
            <button type="button" onClick={stop} className={primary}>
              ⏹ Stop
            </button>
            <span role="status" className="flex items-center gap-2 text-sm font-semibold text-ink">
              <span
                aria-hidden="true"
                className="size-2.5 animate-pulse rounded-full bg-bad motion-reduce:animate-none"
              />
              Recording… <span className="tabular-nums">{clock(seconds)}</span>
              <span className="font-normal text-muted">/ {clock(maxSeconds)}</span>
            </span>
          </>
        ) : (
          <>
            <button
              type="button"
              disabled={state.kind === "asking"}
              onClick={() => void begin()}
              className={state.kind === "done" ? secondary : primary}
            >
              {state.kind === "done" ? "🎙 Record again" : "🎙 Record your answer"}
            </button>
            {state.kind === "asking" ? <span className="text-sm text-muted">Waiting for the microphone…</span> : null}
            {state.kind === "idle" ? (
              <span className="text-sm text-muted">
                Up to {clock(maxSeconds)}. It stays on this device: nothing is uploaded.
              </span>
            ) : null}
          </>
        )}
      </div>
      {state.kind === "done" ? (
        <div className="flex flex-col gap-1">
          <p className="text-sm font-semibold text-ink">
            Your answer <span className="font-normal text-muted">· {clock(state.seconds)}</span>
          </p>
          <audio controls src={state.url} aria-label="Your recorded answer" className="h-10 w-full max-w-md" />
          <p className="text-sm text-muted">Listen back, then compare it with the sample answers.</p>
        </div>
      ) : null}
      {state.kind === "error" ? (
        <p role="alert" className="text-sm text-bad">
          {state.message}
        </p>
      ) : null}
    </section>
  );
}
