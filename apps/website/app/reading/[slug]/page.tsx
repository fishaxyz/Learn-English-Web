import { ReadingLessonDocument } from "@english/graphql";
import { titleCase } from "@english/config/title-case";
import { ExerciseRenderer, LessonLayout, minutes, questionStarts } from "@english/ui";
import { ReadingExperience } from "../../../components/reading-experience";
import { VoiceTags } from "../../../components/voice-tags";
import type { Chunk } from "../../../components/chunk-blocks";
import type { TranslationLink } from "../../../components/translation-links";
import type { Role } from "@english/ui";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import { publicQuery, tagForLesson } from "../../../lib/api";
import { serverEnv } from "../../../lib/env";
import { gradeExercises } from "./actions";

// Rendered per request (the API isn't reachable at build time); its data is still cached by tag and refreshed on publish.
export const dynamic = "force-dynamic";

type Params = Promise<{ slug: string }>;

/** Approved sentence translations, by language, then by the sentence's place (`blockId:start`). */
function translationsByLanguage(list: { locale: string; blockId: string; start: number; text: string }[]) {
  const out: Record<string, Record<string, string>> = {};
  for (const t of list) (out[t.locale] ??= {})[`${t.blockId}:${t.start}`] = t.text;
  return out;
}

/** Each language's chunk translations by sentence (ADR 0021). */
function chunksByLanguage(list: { locale: string; blockId: string; start: number; chunks: Chunk[] }[]) {
  const out: Record<string, Record<string, Chunk[]>> = {};
  for (const t of list) (out[t.locale] ??= {})[`${t.blockId}:${t.start}`] = t.chunks;
  return out;
}

/** Each language's chunk links by sentence (ADR 0022), as the hover code reads them. */
function linksByLanguage(
  list: {
    locale: string;
    blockId: string;
    start: number;
    chunkLinks: { start: number; end: number; targetStart: number; targetEnd: number; role?: Role | null }[];
  }[]
) {
  const out: Record<string, Record<string, TranslationLink[]>> = {};
  for (const t of list) {
    if (!t.chunkLinks.length) continue;
    (out[t.locale] ??= {})[`${t.blockId}:${t.start}`] = t.chunkLinks.map((l) => ({
      sourceStart: l.start,
      sourceEnd: l.end,
      targetStart: l.targetStart,
      targetEnd: l.targetEnd,
      role: l.role ?? null,
    }));
  }
  return out;
}

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;

/** One API call per request, shared by the page and its metadata. */
const getLesson = cache(async (slug: string) => {
  if (!SLUG.test(slug) || slug.length > 120) return null;
  const data = await publicQuery(ReadingLessonDocument, { slug }, ["resources", tagForLesson("READING", slug)]);
  const lesson = data.resourceBySlug;
  return lesson && lesson.__typename === "ReadingResource" ? lesson : null;
});

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const lesson = await getLesson((await params).slug);
  if (!lesson) return { title: "Lesson not found", robots: { index: false } };
  return {
    title: titleCase(lesson.title),
    description: lesson.summary ?? `A ${lesson.cefrLevel ?? ""} English reading lesson.`.replace("  ", " "),
    alternates: { canonical: `/reading/${lesson.slug}` },
    openGraph: { type: "article", title: titleCase(lesson.title), description: lesson.summary ?? undefined },
  };
}

export default async function ReadingLessonPage({
  params,
  searchParams,
}: {
  params: Params;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const lesson = await getLesson((await params).slug);
  // "?preview-translations": marked stand-ins where translations will go, to review the bilingual layout.
  const previewTranslations = "preview-translations" in (await searchParams);
  if (!lesson) notFound();
  const tracks = lesson.audioTracks.filter((t) => t.url);

  // Truthful structured data: only what the page really shows (AGENTS.md §7).
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "LearningResource",
    name: titleCase(lesson.title),
    description: lesson.summary ?? undefined,
    learningResourceType: "Reading",
    educationalLevel: lesson.cefrLevel ? `CEFR ${lesson.cefrLevel}` : undefined,
    inLanguage: "en",
    timeRequired: `PT${Math.max(1, Math.round(lesson.estimatedReadingSeconds / 60))}M`,
    datePublished: lesson.publishedAt,
    url: new URL(`/reading/${lesson.slug}`, serverEnv().SITE_URL).toString(),
  };

  return (
    <>
      <script
        type="application/ld+json"
        // JSON.stringify output with "<" escaped, so the content can't close the script tag.
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }}
      />
      <LessonLayout
        kind="READING"
        level={lesson.cefrLevel}
        title={titleCase(lesson.title)}
        meta={
          <>
            <span>{minutes(lesson.estimatedReadingSeconds)}</span>
            <span>{lesson.wordCount} words</span>
            {/* Who reads the lesson aloud ("Man · UK"), beside how long it is. */}
            {tracks.map((t) => (
              <VoiceTags key={t.id} label={t.label} />
            ))}
            {lesson.topics.map((t) => (
              <Link key={t.slug} href={`/topics/${t.slug}`} className="hover:text-accent hover:underline">
                {t.name}
              </Link>
            ))}
            {lesson.examLabels.map((l) => (
              <span key={l.code} className="rounded-md border border-line px-1.5 text-xs">
                {l.name}
              </span>
            ))}
          </>
        }
      >
        <ReadingExperience
          body={lesson.body}
          lexicalItems={lesson.lexicalItems}
          downloads={lesson.downloads}
          words={lesson.words}
          analysis={lesson.analysis}
          tracks={tracks}
          speakers={lesson.speakerNames}
          previewTranslations={previewTranslations}
          translations={translationsByLanguage(lesson.translations)}
          chunkTranslations={chunksByLanguage(lesson.chunkTranslations)}
          translationLinks={linksByLanguage(lesson.translations)}
          questionCount={lesson.exerciseSets.reduce((n, set) => n + set.questions.length, 0)}
          questions={lesson.exerciseSets.map((set, i) => (
            <ExerciseRenderer
              key={set.id}
              set={set}
              grade={gradeExercises}
              start={questionStarts(lesson.exerciseSets)[i]}
            />
          ))}
        />
      </LessonLayout>
    </>
  );
}
