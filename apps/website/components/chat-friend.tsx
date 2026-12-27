"use client";

import type { CefrLevel, ChatTopic } from "@english/graphql";
import { useEffect, useId, useRef, useState, useSyncExternalStore, useTransition } from "react";
import { chatTurn, type ChatCorrection } from "../app/chat/actions";

/**
 * Chatting (ADR 0046): the learner picks a level and a topic, then chats with Sam, an AI friend. Under a message
 * with real errors, a correction marks each one in red with its fix in green; Sam answers what they meant, so the
 * chat goes on. The chat is kept in this browser only (localStorage).
 */

type Message = { id: string; role: "LEARNER" | "FRIEND"; text: string; correction?: ChatCorrection | null };
type Chat = { level: CefrLevel; topic: ChatTopic; messages: Message[] };

const STORE = "english-skills:chat:v1";
const MAX_WORDS = 60;
const LEVELS: { level: CefrLevel; label: string }[] = [
  { level: "A1", label: "Beginner" },
  { level: "A2", label: "Elementary" },
  { level: "B1", label: "Intermediate" },
  { level: "B2", label: "Upper intermediate" },
  { level: "C1", label: "Advanced" },
  { level: "C2", label: "Proficient" },
];
export const TOPICS: { topic: ChatTopic; label: string; icon: string }[] = [
  { topic: "ANYTHING", label: "Anything", icon: "💬" },
  { topic: "DAILY_LIFE", label: "Daily life", icon: "🏠" },
  { topic: "TRAVEL", label: "Travel", icon: "✈️" },
  { topic: "FOOD", label: "Food", icon: "🍜" },
  { topic: "WORK_STUDY", label: "Work and study", icon: "💼" },
  { topic: "HOBBIES", label: "Hobbies", icon: "⚽" },
  { topic: "FILMS_MUSIC", label: "Films and music", icon: "🎬" },
];

const newId = () => Math.random().toString(36).slice(2, 10);
const wordCount = (s: string) => (s.trim() ? s.trim().split(/\s+/).length : 0);
const history = (messages: Message[]) => messages.slice(-10).map(({ role, text }) => ({ role, text }));

function load(): Chat | null {
  try {
    const raw = window.localStorage.getItem(STORE);
    const chat = raw ? (JSON.parse(raw) as Chat) : null;
    return chat && Array.isArray(chat.messages) && chat.level && chat.topic ? chat : null;
  } catch {
    return null;
  }
}

const noSubscribe = () => () => {};

/** Waits for the browser (the chat is kept there), then shows the saved chat or a new one. */
export function ChatFriend() {
  const inBrowser = useSyncExternalStore(
    noSubscribe,
    () => true,
    () => false
  );
  if (!inBrowser) return <div className="h-96 rounded-3xl bg-surface/60" aria-hidden="true" />;
  return <ChatRoom saved={load()} />;
}

function ChatRoom({ saved }: { saved: Chat | null }) {
  const [chat, setChat] = useState<Chat | null>(saved);
  const [level, setLevel] = useState<CefrLevel>(saved?.level ?? "B1");
  const [topic, setTopic] = useState<ChatTopic>(saved?.topic ?? "ANYTHING");
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<{ message: string; retry: (() => void) | null } | null>(null);
  const [pending, start] = useTransition();
  const end = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const ids = { level: useId(), topic: useId(), draft: useId() };

  useEffect(() => {
    if (chat) window.localStorage.setItem(STORE, JSON.stringify({ ...chat, messages: chat.messages.slice(-200) }));
    else window.localStorage.removeItem(STORE);
  }, [chat]);
  useEffect(() => {
    end.current?.scrollIntoView({ block: "nearest" });
  }, [chat?.messages.length, pending]);

  const begin = () =>
    start(async () => {
      setError(null);
      const r = await chatTurn(level, topic, [], null);
      if (!r.ok) {
        setError({ message: r.message, retry: begin });
        return;
      }
      setChat({ level, topic, messages: [{ id: newId(), role: "FRIEND", text: r.value.reply }] });
      setTimeout(() => box.current?.focus(), 0);
    });

  const answer = (current: Chat, said: Message) =>
    start(async () => {
      setError(null);
      const before = current.messages.filter((m) => m.id !== said.id);
      const r = await chatTurn(current.level, current.topic, history(before), said.text);
      if (!r.ok) {
        setError({ message: r.message, retry: () => answer(current, said) });
        return;
      }
      setChat((c) =>
        c
          ? {
              ...c,
              messages: [
                ...c.messages.map((m) => (m.id === said.id ? { ...m, correction: r.value.correction } : m)),
                { id: newId(), role: "FRIEND", text: r.value.reply },
              ],
            }
          : c
      );
    });

  const send = () => {
    const text = draft.replace(/\s+/g, " ").trim();
    if (!chat || !text || pending || wordCount(text) > MAX_WORDS) return;
    const said: Message = { id: newId(), role: "LEARNER", text };
    const next = { ...chat, messages: [...chat.messages, said] };
    setChat(next);
    setDraft("");
    answer(next, said);
  };

  const restart = () => {
    if (chat && chat.messages.length > 1 && !window.confirm("Start a new chat? This chat will be deleted.")) return;
    setChat(null);
    setError(null);
    setDraft("");
  };

  if (!chat) {
    return (
      <section aria-label="Start a chat" className="flex max-w-3xl flex-col gap-6 rounded-3xl bg-surface p-6 font-sans">
        <fieldset className="flex flex-col gap-3">
          <legend id={ids.level} className="mb-1 font-bold">
            Your level
          </legend>
          <div className="flex flex-wrap gap-2">
            {LEVELS.map((l) => (
              <label
                key={l.level}
                className="flex cursor-pointer items-center gap-2 rounded-full border border-line px-4 py-2 text-sm has-checked:border-accent has-checked:bg-accent-soft has-checked:text-accent"
              >
                <input
                  type="radio"
                  name="level"
                  value={l.level}
                  checked={level === l.level}
                  onChange={() => setLevel(l.level)}
                  className="sr-only"
                />
                <span className="font-bold">{l.level}</span> {l.label}
              </label>
            ))}
          </div>
        </fieldset>
        <fieldset className="flex flex-col gap-3">
          <legend id={ids.topic} className="mb-1 font-bold">
            What do you want to chat about?
          </legend>
          <div className="flex flex-wrap gap-2">
            {TOPICS.map((t) => (
              <label
                key={t.topic}
                className="flex cursor-pointer items-center gap-2 rounded-full border border-line px-4 py-2 text-sm has-checked:border-accent has-checked:bg-accent-soft has-checked:text-accent"
              >
                <input
                  type="radio"
                  name="topic"
                  value={t.topic}
                  checked={topic === t.topic}
                  onChange={() => setTopic(t.topic)}
                  className="sr-only"
                />
                <span aria-hidden="true">{t.icon}</span> {t.label}
              </label>
            ))}
          </div>
        </fieldset>
        {error ? <ErrorLine error={error} pending={pending} /> : null}
        <button
          type="button"
          onClick={begin}
          disabled={pending}
          className="self-start rounded-full bg-accent px-6 py-3 font-bold text-on-accent disabled:opacity-60"
        >
          {pending ? "Sam is joining…" : "Start chatting"}
        </button>
      </section>
    );
  }

  const words = wordCount(draft);
  const chosen = TOPICS.find((t) => t.topic === chat.topic);
  return (
    <section
      aria-label="Chat with Sam"
      className="flex max-w-3xl flex-col gap-4 rounded-3xl bg-surface p-4 font-sans sm:p-6"
    >
      <div className="flex flex-wrap items-center gap-3 border-b border-line pb-3">
        <span
          aria-hidden="true"
          className="grid size-10 place-items-center rounded-full bg-accent-soft text-lg font-bold text-accent"
        >
          S
        </span>
        <div className="flex-1">
          <p className="font-bold">Sam</p>
          <p className="text-sm text-muted">
            Your AI friend · {chat.level} · {chosen?.label}
          </p>
        </div>
        <button
          type="button"
          onClick={restart}
          className="rounded-full border border-line px-4 py-2 text-sm font-bold hover:bg-accent-soft"
        >
          New chat
        </button>
      </div>

      <ol
        role="log"
        aria-live="polite"
        aria-label="Messages"
        className="flex max-h-[60vh] min-h-64 flex-col gap-3 overflow-y-auto pr-1"
      >
        {chat.messages.map((m) =>
          m.role === "FRIEND" ? (
            <li key={m.id} className="max-w-[85%] self-start rounded-2xl rounded-bl-sm bg-paper px-4 py-2.5">
              <span className="sr-only">Sam: </span>
              {m.text}
            </li>
          ) : (
            <li key={m.id} className="flex max-w-[85%] flex-col items-end gap-1.5 self-end">
              <p className="rounded-2xl rounded-br-sm bg-accent px-4 py-2.5 text-on-accent">
                <span className="sr-only">You: </span>
                {m.text}
              </p>
              {m.correction ? <Correction correction={m.correction} /> : null}
            </li>
          )
        )}
        {pending ? (
          <li className="self-start rounded-2xl bg-paper px-4 py-2.5 text-muted" aria-label="Sam is typing">
            <span className="inline-flex gap-1" aria-hidden="true">
              <span className="size-2 animate-bounce rounded-full bg-muted" />
              <span className="size-2 animate-bounce rounded-full bg-muted [animation-delay:150ms]" />
              <span className="size-2 animate-bounce rounded-full bg-muted [animation-delay:300ms]" />
            </span>
          </li>
        ) : null}
        <div ref={end} />
      </ol>

      {error ? <ErrorLine error={error} pending={pending} /> : null}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
        className="flex flex-col gap-1.5"
      >
        <label htmlFor={ids.draft} className="sr-only">
          Your message
        </label>
        <div className="flex items-end gap-2">
          <textarea
            id={ids.draft}
            ref={box}
            value={draft}
            rows={2}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                send();
              }
            }}
            placeholder="Write a message…"
            className="min-h-12 flex-1 resize-y rounded-2xl border border-line bg-paper px-4 py-3 focus:border-accent focus:outline-none"
          />
          <button
            type="submit"
            disabled={pending || !draft.trim() || words > MAX_WORDS}
            className="rounded-full bg-accent px-5 py-3 font-bold text-on-accent disabled:opacity-50"
          >
            Send
          </button>
        </div>
        <p className={`text-xs ${words > MAX_WORDS ? "font-semibold text-bad" : "text-muted"}`} aria-live="polite">
          {words > MAX_WORDS
            ? `Too long: ${words} words. Keep a message under ${MAX_WORDS} words.`
            : "Enter to send · Shift + Enter for a new line · AI replies can be wrong."}
        </p>
      </form>
    </section>
  );
}

function ErrorLine({ error, pending }: { error: { message: string; retry: (() => void) | null }; pending: boolean }) {
  return (
    <p
      role="alert"
      className="flex flex-wrap items-center gap-3 rounded-2xl bg-bad-soft px-4 py-3 text-sm font-semibold text-bad"
    >
      {error.message}
      {error.retry ? (
        <button
          type="button"
          disabled={pending}
          onClick={error.retry}
          className="rounded-full border border-bad px-3 py-1 hover:bg-surface"
        >
          Try again
        </button>
      ) : null}
    </p>
  );
}

/** The learner's message with each error in red (crossed out) and its fix in green, and why, folded away. */
export function Correction({ correction }: { correction: ChatCorrection }) {
  const { original, issues } = correction;
  const parts: React.ReactNode[] = [];
  const chars = Array.from(original); // positions count code points (AGENTS.md §5.2)
  let at = 0;
  const sorted = [...issues].sort((a, b) => a.start - b.start || a.end - b.end);
  sorted.forEach((issue, n) => {
    if (issue.start < at) return;
    parts.push(chars.slice(at, issue.start).join(""));
    const wrong = chars.slice(issue.start, issue.end).join("");
    if (wrong) {
      parts.push(
        issue.suggestion || issue.label !== "Check the spelling" ? (
          <del key={`d${n}`} className="rounded bg-bad-soft px-0.5 text-bad decoration-2">
            <span className="sr-only">wrong: </span>
            {wrong}
          </del>
        ) : (
          <mark key={`m${n}`} className="rounded bg-bad-soft px-0.5 text-bad underline decoration-wavy">
            <span className="sr-only">check the spelling: </span>
            {wrong}
          </mark>
        )
      );
    }
    if (issue.suggestion) {
      parts.push(
        <ins key={`i${n}`} className="ml-0.5 rounded bg-good-soft px-0.5 font-semibold text-good no-underline">
          <span className="sr-only">{wrong ? "fix: " : "add: "}</span>
          {issue.suggestion}
        </ins>,
        issue.start === issue.end ? " " : ""
      );
    }
    at = issue.end;
  });
  parts.push(chars.slice(at).join(""));
  return (
    <div className="w-full rounded-2xl border border-line bg-paper px-4 py-3 text-sm" aria-label="Correction">
      <p className="mb-1 text-xs font-bold uppercase tracking-wide text-muted">
        <span aria-hidden="true">✏️ </span>Correction
      </p>
      <p className="leading-relaxed">{parts}</p>
      <details className="mt-2 text-muted">
        <summary className="cursor-pointer font-semibold text-accent">Why?</summary>
        <ul className="mt-1 flex flex-col gap-1">
          {sorted.map((i, n) => (
            <li key={n}>
              <span className="font-semibold text-ink">
                {i.original || "…"}
                {i.suggestion ? ` → ${i.suggestion}` : ""}
              </span>{" "}
              ({i.label}): {i.explanation}
            </li>
          ))}
        </ul>
      </details>
    </div>
  );
}
