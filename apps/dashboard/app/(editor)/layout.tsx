import Link from "next/link";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { auth, signOut } from "../../auth";
import { LogOutIcon } from "../../components/icons";
import { SidebarNav } from "../../components/sidebar-nav";
import { UserMenu } from "../../components/user-menu";
import { ThemePicker } from "@english/ui";
import { canOpen } from "../../lib/architecture/state";
import { DictionaryOverviewDocument } from "@english/graphql";
import { editorQuery } from "../../lib/api";
import { serverEnv } from "../../lib/env";
import { can, getViewer } from "../../lib/viewer";

export const dynamic = "force-dynamic";

async function signOutAction() {
  "use server";
  await signOut({ redirectTo: "/sign-in" });
}

/**
 * The dashboard frame, in the learner website's theme: a light sidebar card with every section (unbuilt ones marked "Soon"), and a top bar with search
 * and the account menu. On small screens the sidebar becomes a scrolling bar above the page.
 */
export default async function EditorLayout({ children }: { children: ReactNode }) {
  if (!(await auth())) redirect("/sign-in");
  const viewer = await getViewer();
  const membership = viewer.memberships[0];
  // The ElevenLabs credit warning (ADR 0014) shows on every page: from 80% of the month's characters, or paused.
  const credits = membership
    ? await editorQuery(DictionaryOverviewDocument, { siteId: membership.site.id })
        .then((r) => r.dictionaryOverview)
        .catch(() => null)
    : null;
  const architecture = await canOpen();
  const share = credits?.charactersLimit ? (credits.charactersUsed ?? 0) / credits.charactersLimit : null;
  return (
    <div className="mx-auto flex min-h-dvh max-w-[1500px] flex-col gap-4 p-3 sm:p-4 lg:flex-row">
      <aside className="flex shrink-0 flex-col gap-3 rounded-3xl border border-line/70 bg-surface p-4 text-ink shadow-soft lg:sticky lg:top-4 lg:h-[calc(100dvh-2rem)] lg:w-64 lg:gap-2 lg:overflow-y-auto lg:p-5">
        {/* The website's logo tile, so the CMS reads as the same product. */}
        <Link
          href="/"
          className="flex items-center gap-2.5 px-1 pb-2 text-xl font-extrabold tracking-tight focus-visible:outline-2 focus-visible:outline-accent"
        >
          <span
            aria-hidden="true"
            className="grid size-10 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-accent to-accent-strong text-lg text-on-accent shadow-button"
          >
            📖
          </span>
          <span className="flex flex-col leading-tight">
            English Skills
            <span className="text-xs font-bold tracking-wide text-muted uppercase">Dashboard</span>
          </span>
        </Link>
        <nav aria-label="Dashboard" className="-mx-1 flex gap-1 overflow-x-auto px-1 lg:flex-col lg:overflow-visible">
          <SidebarNav items={[{ href: "/", label: "Dashboard", icon: "home", exact: true }]} />
          <SidebarNav
            title="Content"
            items={[
              { href: "/lessons", label: "Reading Library", icon: "book" },
              { label: "Listening Studio", icon: "headphones" },
              { href: "/dictionary", label: "Quick dictionary", icon: "book" },
              { label: "Question Bank", icon: "question" },
              // Owners and admins only (ADR 0027).
              ...(can.bank(membership?.role)
                ? [
                    { href: "/writing-bank", label: "Writing Bank", icon: "article" as const },
                    // The speaking bank (ADR 0042), for the same people.
                    { href: "/speaking-bank", label: "Speaking Bank", icon: "mic" as const },
                    // "Build a sentence" prompts (ADR 0048), for the same people.
                    { href: "/sentence-bank", label: "Sentence Bank", icon: "article" as const },
                  ]
                : []),
              { label: "Blog", icon: "article" },
              { label: "Media Library", icon: "image" },
            ]}
          />
          <SidebarNav
            title="AI tools"
            items={[
              { label: "AI Content Studio", icon: "sparkles" },
              // Owners and admins: which model runs on this Mac (ADR 0043).
              ...(can.localAi(membership?.role)
                ? [{ href: "/local-ai", label: "Local AI models", icon: "sparkles" as const }]
                : []),
            ]}
          />
          {/* Developer only: shown to the roles an Owner allows (ADR 0025). */}
          {architecture ? (
            <SidebarNav title="Developer" items={[{ href: "/architecture", label: "Architecture", icon: "layers" }]} />
          ) : null}
          <SidebarNav
            title="Management"
            items={[
              { label: "Categories", icon: "tag" },
              { label: "Tags", icon: "tag" },
              { label: "Collections", icon: "collection" },
              { label: "Users & Roles", icon: "users" },
              { label: "Settings", icon: "settings" },
            ]}
          />
        </nav>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col gap-6">
        <header className="flex items-center gap-3">
          {/* Results follow the typing: it opens the readings list filtered by what's typed so far. */}
          {/* <Suspense fallback={<div className="max-w-xl flex-1" />}>
            <LiveSearch
              path="/lessons"
              id="top-search"
              label="Search readings"
              placeholder="Search readings by title, topic, address…"
              className="relative max-w-xl flex-1"
              icon={
                <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-muted">
                  <SearchIcon />
                </span>
              }
              inputClassName="w-full rounded-full border border-line/70 bg-surface py-2.5 pl-11 pr-4 text-sm shadow-soft focus-visible:outline-2 focus-visible:outline-accent"
            />
          </Suspense> */}
          <div className="ml-auto flex items-center gap-1">
            <ThemePicker />
            <UserMenu
              email={viewer.email}
              role={membership?.role ?? "VIEWER"}
              websiteUrl={serverEnv().WEBSITE_URL}
              sites={viewer.memberships.map((m) => ({ id: m.site.id, name: m.site.name }))}
              logOut={
                <form action={signOutAction}>
                  <button
                    type="submit"
                    className="flex w-full items-center gap-3 rounded-xl px-3 py-2 text-sm hover:bg-paper"
                  >
                    <LogOutIcon /> Log out
                  </button>
                </form>
              }
            />
          </div>
        </header>
        {credits?.warning ? (
          <p role="alert" className="rounded-2xl bg-bad-soft px-4 py-3 text-sm text-bad">
            {credits.paused
              ? "Quick dictionary voicing is paused: 95% of this month’s ElevenLabs characters are used."
              : `ElevenLabs: ${Math.round((share ?? 0) * 100)}% of this month’s characters are used; Quick dictionary voicing pauses at 95%.`}{" "}
            <Link href="/dictionary" className="font-semibold underline underline-offset-2">
              Open the Quick dictionary
            </Link>
          </p>
        ) : null}
        <main id="main" className="min-w-0 px-1 pb-8">
          {children}
        </main>
      </div>
    </div>
  );
}
