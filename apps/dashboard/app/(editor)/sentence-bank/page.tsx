import { SentenceBankDocument } from "@english/graphql";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { SentenceBankAdmin } from "../../../components/sentence-bank";
import { editorQuery } from "../../../lib/api";
import { can, getViewer, membershipFor } from "../../../lib/viewer";

export const metadata: Metadata = { title: "Sentence Bank" };

/** The Sentence Bank (ADR 0048): prompts for the website's "Build a sentence", made by the local AI, approved here. */
export default async function SentenceBankPage({ searchParams }: { searchParams: Promise<{ site?: string }> }) {
  const viewer = await getViewer();
  const { site } = await searchParams;
  const membership = membershipFor(viewer, site);
  if (!can.bank(membership.role)) notFound();
  const siteId = membership.site.id;
  const { sentenceBank } = await editorQuery(SentenceBankDocument, {
    siteId,
    level: null,
    topic: null,
    status: "DRAFT",
  });
  return (
    <div className="flex flex-col gap-6">
      <div>
        <p className="text-sm text-muted">{membership.site.name}</p>
        <h1 className="text-4xl font-extrabold tracking-tight">Sentence Bank</h1>
        <p className="max-w-3xl text-muted">
          Prompts for the website&apos;s &ldquo;Build a sentence&rdquo;: key words split by slashes, and a model answer.
          The local AI drafts them for a level and topic; you edit, approve or reject them. Learners get approved
          prompts at random, one at a time; when a level and topic have none, the website writes them live.
        </p>
      </div>
      <SentenceBankAdmin siteId={siteId} initial={sentenceBank} />
    </div>
  );
}
