import { LessonListDocument } from "@english/graphql";
import Link from "next/link";
import { LessonList } from "../components/lesson-list";
import { publicQuery } from "../lib/api";
import { LEVEL_TINT, LEVELS } from "../lib/levels";

// Rendered per request (the API isn't reachable at build time); its data is still cached by tag and refreshed on publish.
export const dynamic = "force-dynamic";

const FEATURES = [
  {
    icon: "📖",
    title: "Reading lessons",
    text: "Short texts from A1 to C2, with questions like the IELTS test.",
    tint: "bg-pastel-lilac",
    ink: "text-pastel-lilac-ink",
    href: "/reading",
  },
  {
    icon: "🎧",
    title: "Listen along",
    text: "Hear each lesson read aloud, every word lighting up as it's said.",
    tint: "bg-pastel-pink",
    ink: "text-pastel-pink-ink",
    href: "/reading",
  },
  {
    icon: "📚",
    title: "Quick dictionary",
    text: "Tap any word: its meaning, its sound and a translation.",
    tint: "bg-pastel-mint",
    ink: "text-pastel-mint-ink",
    href: "/dictionary",
  },
  {
    icon: "🎨",
    title: "Analysis Mode",
    text: "See how every sentence is built, part by part, in colour.",
    tint: "bg-pastel-butter",
    ink: "text-pastel-butter-ink",
    href: "/reading",
  },
] as const;

/** A sentence as Analysis Mode shows it, for the hero's preview. */
const SAMPLE = [
  { role: "S", text: "Bright city lights", tint: "bg-role-s", ink: "text-role-s-ink" },
  { role: "V", text: "can draw", tint: "bg-role-v", ink: "text-role-v-ink" },
  { role: "O", text: "birds", tint: "bg-role-o", ink: "text-role-o-ink" },
  { role: "A", text: "off course", tint: "bg-role-a", ink: "text-role-a-ink" },
] as const;

export default async function Home() {
  const data = await publicQuery(LessonListDocument, { first: 6, filter: { kind: "READING" } });
  return (
    <div className="flex flex-col gap-12">
      <section className="relative grid gap-8 overflow-hidden rounded-[2rem] border border-line/70 bg-surface/80 p-6 shadow-soft sm:p-10 lg:grid-cols-[1.15fr_1fr] lg:items-center">
        <div className="flex flex-col gap-5">
          <p className="self-start rounded-full bg-pastel-lilac px-3 py-1 text-sm font-bold text-pastel-lilac-ink">
            ✨ Made for IELTS learners · A1 to C2
          </p>
          <h1 className="text-4xl font-extrabold tracking-tight text-balance sm:text-5xl">
            Read, listen and learn English, <span className="text-accent">one short text at a time</span> 👋
          </h1>
          <p className="max-w-xl text-lg text-muted">
            Every lesson is written for a level. Tap a word to see what it means, hear it read aloud, then check what
            you understood. No account needed.
          </p>
          <div className="flex flex-wrap gap-3 pt-1">
            <Link
              href="/reading"
              className="rounded-full bg-accent px-6 py-3 font-bold text-on-accent shadow-button transition hover:-translate-y-0.5 hover:bg-accent-strong"
            >
              Start reading →
            </Link>
            <Link
              href="/dictionary"
              className="rounded-full border border-line bg-surface px-6 py-3 font-bold hover:border-accent hover:text-accent"
            >
              Open the dictionary
            </Link>
          </div>
          <div className="flex flex-wrap items-center gap-2 pt-1" aria-label="Levels">
            <span className="text-sm font-semibold text-muted">Choose your level:</span>
            {LEVELS.map((level) => (
              <Link
                key={level}
                href={`/levels/${level.toLowerCase()}`}
                className={`rounded-full px-3.5 py-1.5 text-sm font-extrabold transition hover:-translate-y-0.5 hover:shadow-soft ${LEVEL_TINT[level]}`}
              >
                {level}
              </Link>
            ))}
          </div>
        </div>

        {/* A peek at a lesson: a word card and a sentence in Analysis Mode. Decorative. */}
        <div aria-hidden="true" className="relative hidden min-h-72 lg:block">
          <div className="absolute top-2 right-6 left-10 rotate-2 rounded-3xl bg-pastel-pink p-5 shadow-soft">
            <p className="text-xs font-extrabold tracking-wider text-pastel-pink-ink uppercase">📚 Quick dictionary</p>
            <p className="text-lg font-extrabold">
              switched off <span className="text-sm font-bold text-muted">(phrasal v)</span>
            </p>
            <p className="text-sm text-muted">past tense of switch off · UK 🔊 · US 🔊</p>
            <p className="mt-1 text-sm">To stop or disable a device by turning a switch.</p>
            <p className="text-sm font-bold text-pastel-pink-ink">tắt</p>
          </div>
          <div className="absolute right-0 bottom-2 left-0 -rotate-1 rounded-3xl bg-surface p-5 shadow-lift">
            <p className="mb-2 text-xs font-extrabold tracking-wider text-accent uppercase">🎨 Analysis Mode</p>
            <p className="font-reading text-lg leading-loose">
              {SAMPLE.map((p) => (
                <span key={p.role} className="mr-1">
                  <sup className={`mr-0.5 font-sans text-[0.6em] font-bold ${p.ink}`}>{p.role}</sup>
                  <span className={`rounded-sm px-0.5 ${p.tint}`}>{p.text}</span>
                </span>
              ))}
              .
            </p>
          </div>
        </div>
      </section>

      <section aria-label="What you can do" className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        {FEATURES.map((f) => (
          <Link
            key={f.title}
            href={f.href}
            className={`group flex flex-col gap-2 rounded-3xl p-4 shadow-soft sm:gap-3 sm:p-5 transition hover:-translate-y-1 hover:shadow-lift ${f.tint}`}
          >
            <span
              aria-hidden="true"
              className="grid size-12 place-items-center rounded-2xl bg-surface/80 text-2xl shadow-soft"
            >
              {f.icon}
            </span>
            <span className={`text-base font-extrabold sm:text-lg ${f.ink}`}>{f.title}</span>
            <span className="text-sm text-ink/80">{f.text}</span>
          </Link>
        ))}
      </section>

      <section aria-labelledby="latest" className="flex flex-col gap-5">
        <div className="flex items-baseline justify-between gap-4">
          <h2 id="latest" className="text-2xl font-extrabold tracking-tight">
            New reading lessons
          </h2>
          <Link href="/reading" className="rounded-full px-3 py-1 text-sm font-bold text-accent hover:bg-accent-soft">
            All reading lessons →
          </Link>
        </div>
        <LessonList lessons={data.publishedResources.nodes} empty="The first lessons are on their way." />
      </section>
    </div>
  );
}
