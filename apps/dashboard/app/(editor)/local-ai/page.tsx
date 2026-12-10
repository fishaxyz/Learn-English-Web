import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { LocalAiPanel } from "../../../components/local-ai";
import { can, getViewer, membershipFor } from "../../../lib/viewer";
import { loadLocalAi } from "./actions";

export const metadata: Metadata = { title: "Local AI models" };

/** Local AI models (ADR 0043): which model runs on this Mac for each kind of AI work, switched with one click. */
export default async function LocalAiPage({ searchParams }: { searchParams: Promise<{ site?: string }> }) {
  const viewer = await getViewer();
  const { site } = await searchParams;
  const membership = membershipFor(viewer, site);
  if (!can.localAi(membership.role)) notFound();
  const siteId = membership.site.id;
  const initial = await loadLocalAi(siteId);
  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-4xl font-extrabold tracking-tight">Local AI models</h1>
        <p className="max-w-3xl text-muted">
          The AI runs on this Mac in two places, each on its own port. Choose which model runs in each, or turn one off
          to free its memory. The apps keep working with whatever model is there: switch, then try a task to compare.
        </p>
      </div>
      <LocalAiPanel siteId={siteId} initial={initial} />
    </div>
  );
}
