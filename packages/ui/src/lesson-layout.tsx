import type { ReactNode } from "react";

const KIND_LABEL: Record<string, string> = {
  READING: "Reading",
  LISTENING: "Listening",
  LEXICAL_COLLECTION: "Vocabulary",
  ARTICLE: "Article",
};

/** Each level its own colour, from easy (green) to hard (pink): the theme's kind tints, in both apps. */
const LEVEL_TINT: Record<string, string> = {
  A1: "bg-kind-collocation text-kind-collocation-ink",
  A2: "bg-kind-keyword text-kind-keyword-ink",
  B1: "bg-kind-phrasal text-kind-phrasal-ink",
  B2: "bg-kind-idiom text-kind-idiom-ink",
  C1: "bg-kind-structure text-kind-structure-ink",
  C2: "bg-kind-paraphrase text-kind-paraphrase-ink",
};

export function LevelBadge({ level }: { level: string | null | undefined }) {
  if (!level) return null;
  return (
    <span
      className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-extrabold tracking-wide ${
        LEVEL_TINT[level] ?? "bg-accent-soft text-accent"
      }`}
    >
      {level}
    </span>
  );
}

export const minutes = (seconds: number) => `${Math.max(1, Math.round(seconds / 60))} min read`;

/**
 * A lesson page's frame, shared by the website and the dashboard's preview: the title block, the text, then
 * whatever follows (vocabulary, exercises). With an `aside`, a side panel sits on the right on wide screens.
 */
export function LessonLayout({
  kind,
  level,
  title,
  summary,
  meta,
  children,
  after,
  aside,
}: {
  kind: string;
  level?: string | null;
  title: string;
  summary?: string | null;
  meta?: ReactNode;
  children: ReactNode;
  after?: ReactNode;
  /** A panel on the right (wide screens only), e.g. the reading settings. */
  aside?: ReactNode;
}) {
  const article = (
    <article className="mx-auto flex w-full max-w-3xl flex-col gap-10">
      <header className="flex flex-col gap-3">
        <p className="flex items-center gap-2 text-sm font-semibold uppercase tracking-wider text-accent">
          {KIND_LABEL[kind] ?? kind}
          <LevelBadge level={level} />
        </p>
        <h1 className="font-display text-4xl font-bold tracking-tight text-balance text-ink sm:text-5xl">{title}</h1>
        {summary ? <p className="text-lg text-muted">{summary}</p> : null}
        {meta ? <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted">{meta}</div> : null}
      </header>
      <div className="lesson-text font-reading text-[1.1875rem] leading-[1.75] text-ink">{children}</div>
      {after}
    </article>
  );
  if (!aside) return article;
  return (
    <div className="mx-auto grid w-full max-w-6xl gap-10 lg:grid-cols-[minmax(0,1fr)_15rem]">
      {article}
      <aside className="hidden lg:block">
        <div className="sticky top-6">{aside}</div>
      </aside>
    </div>
  );
}
