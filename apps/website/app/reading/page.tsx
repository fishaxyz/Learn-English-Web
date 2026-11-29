import { LessonListDocument, type CefrLevel } from "@english/graphql";
import type { Metadata } from "next";
import Link from "next/link";
import { LessonList, NextPage } from "../../components/lesson-list";
import { ApiError, publicQuery } from "../../lib/api";
import { LEVELS } from "../../lib/levels";

// Rendered per request (the API isn't reachable at build time); its data is still cached by tag and refreshed on publish.
export const dynamic = "force-dynamic";

type Search = Promise<{ level?: string; after?: string; q?: string }>;

/** The search as typed (trimmed and kept short), or undefined. */
const queryOf = (value: string | undefined) => value?.trim().slice(0, 100) || undefined;

/** /reading with the level and search kept, and anything else given. */
const readingHref = (params: { level?: string; q?: string; after?: string }) => {
  const query = new URLSearchParams(Object.entries(params).filter(([, v]) => v) as [string, string][]).toString();
  return query ? `/reading?${query}` : "/reading";
};

const levelOf = (value: string | undefined) => LEVELS.find((l) => l === value?.toUpperCase()) as CefrLevel | undefined;

export async function generateMetadata({ searchParams }: { searchParams: Search }): Promise<Metadata> {
  const { level, after, q } = await searchParams;
  return {
    title: "Reading lessons",
    description: "Short English reading texts for every level, with vocabulary and comprehension exercises.",
    alternates: { canonical: "/reading" },
    // Filtered and later pages are for people, not search engines (one indexable list, AGENTS.md §7).
    ...(level || after || q ? { robots: { index: false, follow: true } } : {}),
  };
}

export default async function ReadingIndex({ searchParams }: { searchParams: Search }) {
  const { level: rawLevel, after, q: rawQuery } = await searchParams;
  const level = levelOf(rawLevel);
  const q = queryOf(rawQuery);
  let data;
  try {
    data = await publicQuery(LessonListDocument, {
      first: 12,
      after: after ?? null,
      filter: { kind: "READING", ...(level ? { cefrLevel: level } : {}), ...(q ? { search: q } : {}) },
    });
  } catch (error) {
    // A stale or forged cursor: start again from the first page.
    if (error instanceof ApiError && error.code === "VALIDATION_ERROR") {
      data = await publicQuery(LessonListDocument, {
        first: 12,
        filter: { kind: "READING", ...(level ? { cefrLevel: level } : {}), ...(q ? { search: q } : {}) },
      });
    } else throw error;
  }
  const { nodes, pageInfo } = data.publishedResources;
  const next = pageInfo.hasNextPage && pageInfo.endCursor ? readingHref({ level, q, after: pageInfo.endCursor }) : null;

  return (
    <div className="flex flex-col gap-8">
      <header className="flex flex-col gap-3">
        <h1 className="text-4xl font-extrabold tracking-tight">Reading</h1>
        <p className="max-w-2xl text-lg text-muted">
          Short texts with the words you need explained in place, and questions to check your understanding.
        </p>
      </header>
      {/* A plain form: it works without JavaScript, and each search has its own link. */}
      <form
        role="search"
        action="/reading"
        className="flex max-w-2xl items-center gap-2 rounded-full border border-line/70 bg-surface p-1.5 pl-5 shadow-soft focus-within:border-accent"
      >
        <span aria-hidden="true" className="text-muted">
          🔍
        </span>
        <label htmlFor="lesson-search" className="sr-only">
          Find a lesson
        </label>
        <input
          id="lesson-search"
          name="q"
          type="search"
          defaultValue={q ?? ""}
          maxLength={100}
          placeholder="Search lessons…"
          className="min-w-0 flex-1 bg-transparent py-2 text-base outline-none placeholder:text-muted"
        />
        {level ? <input type="hidden" name="level" value={level} /> : null}
        <button
          type="submit"
          className="rounded-full bg-accent px-5 py-2 font-bold text-on-accent shadow-button hover:bg-accent-strong"
        >
          Search
        </button>
      </form>
      <nav aria-label="Filter by level" className="flex flex-wrap gap-2">
        <Link
          href={readingHref({ q })}
          aria-current={!level ? "page" : undefined}
          className="rounded-full border border-line bg-surface px-4 py-1.5 text-sm font-bold shadow-soft hover:border-accent hover:text-accent aria-[current=page]:border-accent aria-[current=page]:bg-accent aria-[current=page]:text-on-accent aria-[current=page]:shadow-button"
        >
          All levels
        </Link>
        {LEVELS.map((l) => (
          <Link
            key={l}
            href={readingHref({ level: l, q })}
            aria-current={level === l ? "page" : undefined}
            className="rounded-full border border-line bg-surface px-4 py-1.5 text-sm font-bold shadow-soft hover:border-accent hover:text-accent aria-[current=page]:border-accent aria-[current=page]:bg-accent aria-[current=page]:text-on-accent aria-[current=page]:shadow-button"
          >
            {l}
          </Link>
        ))}
      </nav>
      {q ? (
        <p className="-mt-2 flex flex-wrap items-baseline gap-x-3 text-muted" role="status">
          <span>
            Lessons matching <strong className="text-ink">“{q}”</strong>
            {level ? ` at ${level}` : ""}
          </span>
          <Link href={readingHref({ level })} className="font-bold text-accent hover:underline">
            Clear search
          </Link>
        </p>
      ) : null}
      <LessonList
        lessons={nodes}
        empty={
          q
            ? `No lessons match “${q}”${level ? ` at ${level}` : ""}. Try another word, or clear the search.`
            : level
              ? `No ${level} reading lessons yet.`
              : "No reading lessons yet."
        }
      />
      <NextPage href={next} />
    </div>
  );
}
