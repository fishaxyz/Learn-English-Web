"use client";

import type {
  DictionaryEntryFieldsFragment as Entry,
  DictionaryOverviewFieldsFragment as Overview,
  VoiceCatalogQuery,
} from "@english/graphql";
import { useEffect, useId, useRef, useState, useTransition } from "react";
import * as actions from "../app/(editor)/dictionary/actions";
import { Spinner } from "./editor-section";

type Voice = VoiceCatalogQuery["voiceCatalog"]["voices"][number];
const POS: Record<string, string> = { noun: "n", verb: "v", adj: "adj", adv: "adv" };
const number = (n: number) => n.toLocaleString("en");

const button = "rounded-full px-4 py-1.5 text-sm font-semibold disabled:opacity-50";
const primary = `${button} bg-accent text-on-accent hover:bg-accent-strong`;
const secondary = `${button} border border-line bg-surface hover:border-accent`;
const input = "rounded-lg border border-line bg-paper px-3 py-1.5 text-sm";

function play(url: string | null | undefined) {
  if (url) void new Audio(url).play().catch(() => {});
}

/** One word: its card's content, editable, and its sounds. */
function EntryRow({
  siteId,
  entry,
  editable,
  onSaved,
  onMessage,
}: {
  siteId: string;
  entry: Entry;
  editable: boolean;
  onSaved: (e: Entry) => void;
  onMessage: (m: { tone: "good" | "bad"; text: string }) => void;
}) {
  const [editing, setEditing] = useState(false);
  const vi = entry.translations.find((t) => t.language === "vi");
  const [fields, setFields] = useState({
    ipaUk: entry.ipaUk ?? "",
    ipaUs: entry.ipaUs ?? "",
    definition: entry.definition ?? "",
    vietnamese: vi?.text ?? "",
  });
  const [pending, start] = useTransition();
  const id = useId();
  const save = () =>
    start(async () => {
      const r = await actions.updateDictionaryEntry(siteId, entry.id, fields);
      if (!r.ok) return onMessage({ tone: "bad", text: r.message });
      onSaved(r.value);
      setEditing(false);
      onMessage({ tone: "good", text: `Saved “${entry.word}”: every lesson shows the change.` });
    });
  const remake = () =>
    start(async () => {
      const r = await actions.makeDictionaryDetails(siteId, { entryId: entry.id });
      onMessage(
        r.ok
          ? { tone: "good", text: `“${entry.word}” is in line for the local AI: its details show here when made.` }
          : { tone: "bad", text: r.message }
      );
    });
  const revoice = () =>
    start(async () => {
      const r = await actions.revoiceDictionary(siteId, [entry.id]);
      onMessage(
        r.ok
          ? { tone: "good", text: `“${entry.word}” will be voiced again in the current voices.` }
          : { tone: "bad", text: r.message }
      );
    });
  const speaker = (label: string, url: string | null | undefined) => (
    <button
      type="button"
      disabled={!url}
      onClick={() => play(url)}
      aria-label={`${entry.word}, ${label}`}
      title={
        url ? `Play (${label})` : entry.audioError ? `Couldn't voice: ${entry.audioError}` : "Waiting to be voiced"
      }
      className="rounded-full border border-line px-2 py-0.5 text-xs font-semibold hover:border-accent disabled:opacity-40"
    >
      🔊 {label}
    </button>
  );
  return (
    <li className="flex flex-col gap-2 rounded-2xl border border-line bg-surface p-4">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <span className="text-lg font-semibold">{entry.word}</span>
        <span className="text-sm text-muted">
          ({entry.word.includes(" ") ? (entry.pos === "verb" ? "phrasal v" : "phrase") : (POS[entry.pos] ?? entry.pos)})
        </span>
        <span className="text-sm">UK {entry.ipaUk ?? "—"}</span>
        <span className="text-sm">US {entry.ipaUs ?? "—"}</span>
        <span className="ml-auto flex gap-1.5">
          {speaker("UK", entry.audioUk)}
          {speaker("US", entry.audioUs)}
        </span>
      </div>
      {editing ? (
        <div className="grid gap-2 sm:grid-cols-2">
          {(
            [
              ["ipaUk", "UK pronunciation (IPA)"],
              ["ipaUs", "US pronunciation (IPA)"],
              ["definition", "Short English meaning"],
              ["vietnamese", "Vietnamese"],
            ] as const
          ).map(([key, label]) => (
            <label key={key} htmlFor={`${id}-${key}`} className="flex flex-col gap-1 text-sm font-medium">
              {label}
              <input
                id={`${id}-${key}`}
                value={fields[key]}
                onChange={(e) => setFields((f) => ({ ...f, [key]: e.target.value }))}
                className={input}
              />
            </label>
          ))}
          <div className="flex gap-2 sm:col-span-2">
            <button type="button" onClick={save} disabled={pending} className={primary}>
              Save
            </button>
            <button type="button" onClick={() => setEditing(false)} disabled={pending} className={secondary}>
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <>
          <p className="text-sm">{entry.definition ?? <span className="text-muted">No meaning</span>}</p>
          <p className="text-sm">
            {vi ? (
              <>
                <span lang="vi" className="font-semibold text-accent">
                  {vi.text}
                </span>
                {vi.source === "AI" ? (
                  <span className="ml-2 rounded-full bg-sun px-2 py-0.5 text-xs text-on-pastel">
                    machine translation
                  </span>
                ) : null}
              </>
            ) : (
              <span className="text-muted">No Vietnamese yet</span>
            )}
          </p>
          {entry.audioError ? <p className="text-sm text-bad">Couldn’t be voiced: {entry.audioError}</p> : null}
          <p className="text-sm text-muted">
            {entry.details ? (
              <>
                Details: {entry.details.meanings.length} meaning{entry.details.meanings.length === 1 ? "" : "s"}
                {entry.details.family.length ? ` · family: ${entry.details.family.map((f) => f.word).join(", ")}` : ""}
                {entry.details.synonyms.length
                  ? ` · synonyms: ${entry.details.synonyms.map((s) => s.word).join(", ")}`
                  : ""}
              </>
            ) : entry.detailsError ? (
              <span className="text-bad">No details: {entry.detailsError}</span>
            ) : (
              "No details yet"
            )}
          </p>
          {editable ? (
            <div className="flex gap-2">
              <button type="button" onClick={() => setEditing(true)} className={secondary}>
                Edit
              </button>
              <button type="button" onClick={revoice} disabled={pending} className={secondary}>
                Voice again
              </button>
              <button type="button" onClick={remake} disabled={pending} className={secondary}>
                {entry.details ? "Make details again" : "Make details"}
              </button>
            </div>
          ) : null}
        </>
      )}
    </li>
  );
}

/**
 * The Quick dictionary admin page (ADR 0014): the credit meter (a warning from 80%, voicing stops at 95% until
 * resumed), the UK and US voices, adding words from lessons published before the dictionary, and every word to
 * check or correct.
 */
export function DictionaryAdmin({
  siteId,
  editable,
  initialOverview,
  initialEntries,
  voices,
}: {
  siteId: string;
  editable: boolean;
  initialOverview: Overview;
  initialEntries: Entry[];
  voices: Voice[];
}) {
  const [overview, setOverview] = useState(initialOverview);
  const [entries, setEntries] = useState(initialEntries);
  const [search, setSearch] = useState("");
  const [voiceUk, setVoiceUk] = useState(initialOverview.voiceUk ?? "");
  const [voiceUs, setVoiceUs] = useState(initialOverview.voiceUs ?? "");
  const [message, setMessage] = useState<{ tone: "good" | "bad"; text: string } | null>(null);
  const [pending, start] = useTransition();
  const ids = { uk: useId(), us: useId(), search: useId() };

  const refresh = async () => {
    const r = await actions.dictionaryOverview(siteId);
    if (r.ok) setOverview(r.value);
  };
  const run = <T,>(
    work: () => Promise<{ ok: true; value?: T } | { ok: false; message?: string }>,
    done: string | ((value: T) => string)
  ) =>
    start(async () => {
      const r = await work();
      setMessage(
        r.ok
          ? { tone: "good", text: typeof done === "string" ? done : done(r.value as T) }
          : { tone: "bad", text: r.message ?? "Something went wrong." }
      );
      await refresh();
    });
  // While the local AI makes word details (or rests between chunks), the count follows it.
  const details = overview.details;
  const restingUntil = details.restingUntil ? new Date(details.restingUntil as string) : null;
  const working = details.working || details.chunksLeft > 0;
  useEffect(() => {
    if (!working) return;
    const timer = setInterval(async () => {
      const r = await actions.dictionaryOverview(siteId);
      if (r.ok) setOverview(r.value);
    }, 15_000);
    return () => clearInterval(timer);
  }, [working, siteId]);
  // Results follow the typing, after a short pause; only the latest search's answer is kept.
  const latest = useRef(0);
  const typed = useRef(false);
  const find = (text: string) => {
    const ask = ++latest.current;
    void actions.searchDictionary(siteId, text).then((r) => {
      if (ask !== latest.current) return;
      if (r.ok) setEntries(r.value);
      else setMessage({ tone: "bad", text: r.message });
    });
  };
  useEffect(() => {
    if (!typed.current) return;
    const timer = setTimeout(() => find(search), 250);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search]);

  const used = overview.charactersUsed;
  const limit = overview.charactersLimit;
  const share = used !== null && used !== undefined && limit ? used / limit : null;
  const card = "flex flex-col gap-3 rounded-2xl border border-line bg-surface p-5";
  const voiceName = (id: string | null | undefined) => voices.find((v) => v.id === id)?.name ?? id ?? "—";
  return (
    <div className="flex flex-col gap-6">
      {overview.warning ? (
        <p role="alert" className="rounded-2xl bg-bad-soft px-4 py-3 text-sm text-bad">
          {overview.paused
            ? "Voicing is paused: 95% of this month’s ElevenLabs characters are used. New words wait without sound until the allowance renews or you resume."
            : `ElevenLabs: ${Math.round((share ?? 0) * 100)}% of this month’s characters are used. Voicing pauses at 95%.`}
        </p>
      ) : null}
      {message ? (
        <p role="status" className={`text-sm ${message.tone === "bad" ? "text-bad" : "text-good"}`}>
          {message.text}
        </p>
      ) : null}

      <div className="grid gap-4 md:grid-cols-3">
        <section className={card} aria-label="Words">
          <h2 className="font-semibold">Words</h2>
          <p className="text-3xl font-extrabold">{number(overview.entries)}</p>
          <ul className="text-sm text-muted">
            <li>{number(overview.waitingVoices)} waiting to be voiced</li>
            {overview.failedVoices ? (
              <li className="text-bad">{number(overview.failedVoices)} couldn’t be voiced</li>
            ) : null}
            <li>{number(overview.machineTranslations)} machine translations (Vietnamese)</li>
            <li>{number(overview.withoutVietnamese)} without Vietnamese yet</li>
          </ul>
        </section>

        <section className={card} aria-label="ElevenLabs credits">
          <h2 className="font-semibold">ElevenLabs credits</h2>
          {share !== null ? (
            <>
              <p className="text-3xl font-extrabold">{Math.round(share * 100)}%</p>
              <div className="h-2 overflow-hidden rounded-full bg-line" aria-hidden="true">
                <div
                  className={`h-full ${share >= 0.95 ? "bg-bad" : share >= 0.8 ? "bg-sun" : "bg-accent"}`}
                  style={{ width: `${Math.min(100, share * 100)}%` }}
                />
              </div>
              <p className="text-sm text-muted">
                {number(used ?? 0)} of {number(limit ?? 0)} characters this month. A warning shows at 80%; voicing stops
                at 95%.
              </p>
            </>
          ) : (
            <p className="text-sm text-muted">Checked when words are first voiced.</p>
          )}
          <p className="text-sm">{overview.paused ? "Voicing is paused." : "Voicing is on."}</p>
          {editable && overview.paused ? (
            <button
              type="button"
              disabled={pending}
              onClick={() =>
                run(() => actions.resumeDictionaryVoicing(siteId), "Voicing resumes; credits are checked again first.")
              }
              className={`${primary} self-start`}
            >
              Resume voicing
            </button>
          ) : null}
        </section>

        <section className={card} aria-label="Voices">
          <h2 className="font-semibold">Voices</h2>
          {editable && voices.length ? (
            <>
              {(
                [
                  ["uk", "UK voice", voiceUk, setVoiceUk],
                  ["us", "US voice", voiceUs, setVoiceUs],
                ] as const
              ).map(([accent, label, value, set]) => (
                <label key={accent} htmlFor={ids[accent]} className="flex flex-col gap-1 text-sm font-medium">
                  {label}
                  <select id={ids[accent]} value={value} onChange={(e) => set(e.target.value)} className={input}>
                    {voices
                      .filter((v) => v.accent === (accent === "uk" ? "UK" : "US"))
                      .map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.name} ({v.gender === "FEMALE" ? "woman" : "man"})
                        </option>
                      ))}
                  </select>
                </label>
              ))}
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={pending || (voiceUk === overview.voiceUk && voiceUs === overview.voiceUs)}
                  onClick={() =>
                    run(
                      () => actions.setDictionaryVoices(siteId, voiceUk, voiceUs),
                      "Saved: new words use these voices."
                    )
                  }
                  className={primary}
                >
                  Save voices
                </button>
                <button
                  type="button"
                  disabled={pending || !overview.entries}
                  onClick={() => {
                    if (
                      window.confirm(
                        `Voice all ${number(overview.entries)} words again in the current voices? This uses roughly ${number(overview.entries * 14)} ElevenLabs characters.`
                      )
                    ) {
                      run(() => actions.revoiceDictionary(siteId, "all"), "All words will be voiced again.");
                    }
                  }}
                  className={secondary}
                >
                  Voice all words again
                </button>
              </div>
            </>
          ) : (
            <p className="text-sm">
              UK: {voiceName(overview.voiceUk)}
              <br />
              US: {voiceName(overview.voiceUs)}
            </p>
          )}
        </section>
      </div>

      <section className={card} aria-label="Word details">
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="flex-1 font-semibold">Word details: meanings, word family and synonyms with examples</h2>
          {details.working ? (
            <span role="status" className="flex items-center gap-2 text-sm text-muted">
              <Spinner className="size-4" /> The local AI is writing them (about 40 s a word)…
            </span>
          ) : restingUntil ? (
            <span role="status" className="text-sm text-muted">
              Resting to cool down until {restingUntil.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
            </span>
          ) : details.waitingForApproval ? (
            <span role="status" className="rounded-full bg-sun px-3 py-1 text-sm font-medium text-on-pastel">
              Waiting for your approval
            </span>
          ) : null}
        </div>
        {(
          [
            ["Common words (NGSL + academic)", details.commonDone, details.commonTotal],
            ["All words", details.done, details.total],
          ] as const
        ).map(([label, done, total]) => (
          <div key={label} className="flex flex-col gap-1">
            <p className="text-sm">
              {label}: {number(done)} of {number(total)}
            </p>
            <div className="h-2 overflow-hidden rounded-full bg-line/70" aria-hidden="true">
              <div
                className="h-full rounded-full bg-accent"
                style={{ width: `${Math.round((done / Math.max(1, total)) * 100)}%` }}
              />
            </div>
          </div>
        ))}
        <p className="text-sm text-muted">
          {details.failed ? `${number(details.failed)} the AI couldn’t do. ` : ""}
          The local AI (the main model) works in chunks of 10 words, most common first, and rests 5 minutes after each
          chunk to cool the computer down. It stops when the approved chunks are used up
          {details.chunksLeft ? ` (${details.chunksLeft} chunk${details.chunksLeft === 1 ? "" : "s"} left)` : ""}.
          Learners see the details at once on the Dictionary page, marked as AI examples.
        </p>
        {editable ? (
          <div className="flex flex-wrap gap-2">
            {details.done + details.failed < details.total
              ? ([5, 10] as const).map((n) => (
                  <button
                    key={n}
                    type="button"
                    disabled={pending}
                    onClick={() =>
                      run(
                        () => actions.makeDictionaryDetails(siteId, { approve: n }),
                        `Approved ${n} more chunks (${n * 10} words): the local AI carries on in the background.`
                      )
                    }
                    className={n === 5 ? primary : secondary}
                  >
                    Approve next {n} chunks ({n * 10} words)
                  </button>
                ))
              : null}
            {details.failed ? (
              <button
                type="button"
                disabled={pending}
                onClick={() =>
                  run(
                    () => actions.makeDictionaryDetails(siteId, { retryFailed: true }),
                    "The words the AI couldn’t do are back in line: they go in the approved chunks."
                  )
                }
                className={secondary}
              >
                Try the failed ones again
              </button>
            ) : null}
          </div>
        ) : null}
      </section>

      {editable && overview.wordBank < 3700 ? (
        <section className={`${card} md:flex-row md:items-center`} aria-label="Common word bank">
          <p className="flex-1 text-sm">
            The common word bank: the 2,809 words of the New General Service List and the 957 of the New Academic Word
            List (by Browne, Culligan and Phillips, CC BY-SA 4.0). {number(overview.wordBank)} are in the dictionary.
            Adding them voices the new words, which uses roughly {number(3766 * 14)} ElevenLabs characters at most.
          </p>
          <button
            type="button"
            disabled={pending}
            onClick={() => {
              if (
                window.confirm("Add the common word bank (about 3,770 words) and voice the new ones with ElevenLabs?")
              )
                run(
                  () => actions.addWordBank(siteId),
                  (v) =>
                    `Word bank: ${number(v.added)} added, ${number(v.updated)} already here${v.skipped.length ? `, ${v.skipped.length} not found in Wiktionary` : ""}. New words are voiced in the background.`
                );
            }}
            className={primary}
          >
            Add the word bank
          </button>
        </section>
      ) : null}

      {editable && overview.lessonsWithoutWords ? (
        <section className={`${card} md:flex-row md:items-center`} aria-label="Published lessons">
          <p className="flex-1 text-sm">
            {number(overview.lessonsWithoutWords)} published lesson{overview.lessonsWithoutWords === 1 ? "" : "s"} were
            published before the Quick dictionary, or before it knew phrases (“relied on”, “took … away”):{" "}
            {overview.lessonsWithoutWords === 1 ? "its" : "their"} words aren’t all in it yet. Adding them voices the
            new words and phrases (words already in the dictionary aren’t voiced again), which uses ElevenLabs
            characters.
          </p>
          <button
            type="button"
            disabled={pending}
            onClick={() =>
              run(
                () => actions.addWordsFromPublished(siteId),
                "Adding the words in the background: they appear here as the worker finishes each lesson."
              )
            }
            className={primary}
          >
            Add words from published lessons
          </button>
        </section>
      ) : null}

      <section className="flex flex-col gap-3" aria-label="Words in the dictionary">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            find(search);
          }}
          role="search"
          className="flex gap-2"
        >
          <label htmlFor={ids.search} className="sr-only">
            Find a word
          </label>
          <input
            id={ids.search}
            value={search}
            onChange={(e) => {
              typed.current = true;
              setSearch(e.target.value);
            }}
            type="search"
            autoComplete="off"
            placeholder="Find a word (starts with)…"
            className={`${input} w-full max-w-sm bg-surface`}
          />
        </form>
        <p className="text-sm text-muted">{search.trim() ? "Matching words" : "The newest words"} (up to 50)</p>
        <p className="text-xs text-muted">
          Meanings, pronunciations and Wiktionary&apos;s translations come from Wiktionary (CC BY-SA 4.0): entries stay
          under that licence after you correct them, and the site credits Wiktionary on every card. Machine and your own
          Vietnamese translations are yours.
        </p>
        {entries.length ? (
          <ul className="flex flex-col gap-2">
            {entries.map((e) => (
              <EntryRow
                key={e.id}
                siteId={siteId}
                entry={e}
                editable={editable}
                onMessage={setMessage}
                onSaved={(saved) => setEntries((now) => now.map((x) => (x.id === saved.id ? saved : x)))}
              />
            ))}
          </ul>
        ) : (
          <p className="rounded-2xl border border-dashed border-line p-10 text-center text-muted">
            {search.trim() ? "No word starts with that." : "No words yet: publish a lesson and its words appear here."}
          </p>
        )}
      </section>
    </div>
  );
}
