"use client";

import { useState, useTransition } from "react";
import * as actions from "../app/(editor)/speaking-bank/actions";
import type { SpeakingQuestion } from "../app/(editor)/speaking-bank/actions";
import { hintsText, parseHints } from "../lib/speaking-pack";

const button =
  "rounded-full border border-line bg-surface px-4 py-1.5 text-sm font-semibold hover:border-accent disabled:opacity-50";
const primary =
  "rounded-full bg-accent px-4 py-1.5 text-sm font-semibold text-on-accent hover:bg-accent-strong disabled:opacity-50";

type Notice = { tone: "good" | "bad"; text: string } | null;

/**
 * A question's hints for learners (ADR 0042, update): shown folded, and edited as text in the pack's own format
 * ("Ideas to think about:", "You could start with:", "Useful words and phrases:", "Impressive sentence structures:").
 */
export function SpeakingHintsPanel({
  q,
  siteId,
  onDone,
}: {
  q: SpeakingQuestion;
  siteId: string;
  onDone: (notice: Notice) => void;
}) {
  const [pending, start] = useTransition();
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState("");
  const h = q.hints;

  const open = () => {
    setText(
      hintsText(h) ||
        "Ideas to think about:\n- \nYou could start with: \nUseful words and phrases:\n- \nImpressive sentence structures:\n- "
    );
    setEditing(true);
  };
  const save = () =>
    start(async () => {
      const r = await actions.updateHints(siteId, q.id, parseHints(text));
      if (r.ok) setEditing(false);
      onDone(r.ok ? { tone: "good", text: "Hints saved." } : { tone: "bad", text: r.message });
    });

  if (editing) {
    return (
      <div className="flex flex-col gap-2 rounded-xl bg-paper p-3">
        <label className="flex flex-col gap-1 text-sm font-semibold">
          💡 Hints for learners
          <span className="text-xs font-normal text-muted">
            One item per line; put a translation after “ – ”. Clear everything to remove the hints.
          </span>
          <textarea
            rows={14}
            className="rounded-xl border border-line bg-surface px-3 py-2 font-mono text-xs focus-visible:outline-2 focus-visible:outline-accent"
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
        </label>
        <div className="flex gap-2">
          <button type="button" className={primary} disabled={pending} onClick={save}>
            Save hints
          </button>
          <button type="button" className={button} onClick={() => setEditing(false)}>
            Cancel
          </button>
        </div>
      </div>
    );
  }
  if (!h) {
    return (
      <button type="button" className={`${button} self-start`} onClick={open}>
        💡 Add hints
      </button>
    );
  }
  return (
    <details className="rounded-xl bg-paper px-3 py-2 text-sm">
      <summary className="cursor-pointer font-semibold">
        💡 Hints · {h.ideas.length} ideas · {h.words.length} words and phrases · {h.structures.length} structures
      </summary>
      <div className="mt-2 flex flex-col gap-3">
        {h.ideas.length ? (
          <div>
            <p className="font-medium">Ideas to think about</p>
            <ul className="ml-5 list-disc text-muted">
              {h.ideas.map((i) => (
                <li key={i}>{i}</li>
              ))}
            </ul>
          </div>
        ) : null}
        {h.start ? (
          <p>
            <span className="font-medium">You could start with: </span>“{h.start.text}”
            {h.start.translation ? <span className="text-muted"> – {h.start.translation}</span> : null}
          </p>
        ) : null}
        {h.words.length ? (
          <div>
            <p className="font-medium">Useful words and phrases</p>
            <ul className="ml-5 list-disc">
              {h.words.map((w) => (
                <li key={w.text}>
                  {w.text}
                  {w.translation ? <span className="text-muted"> – {w.translation}</span> : null}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        {h.structures.length ? (
          <div>
            <p className="font-medium">Impressive sentence structures</p>
            <ul className="ml-5 list-disc">
              {h.structures.map((s) => (
                <li key={s.pattern}>
                  <span className="font-medium">{s.pattern}</span>
                  {s.example ? <>: “{s.example}”</> : null}
                  {s.translation ? <span className="text-muted"> – {s.translation}</span> : null}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        <button type="button" className={`${button} self-start`} onClick={open}>
          Edit hints
        </button>
      </div>
    </details>
  );
}
