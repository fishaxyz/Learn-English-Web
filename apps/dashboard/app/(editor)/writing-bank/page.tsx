import { WritingBankDocument } from "@english/graphql";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { WritingBankAdmin } from "../../../components/writing-bank";
import { editorQuery } from "../../../lib/api";
import { can, getViewer, membershipFor } from "../../../lib/viewer";

export const metadata: Metadata = { title: "Writing Bank" };

/** The Writing Bank (ADR 0027): questions for the website's Writing check, made by the local AI, approved here. */
export default async function WritingBank({ searchParams }: { searchParams: Promise<{ site?: string }> }) {
  const viewer = await getViewer();
  const { site } = await searchParams;
  const membership = membershipFor(viewer, site);
  if (!can.bank(membership.role)) notFound();
  const siteId = membership.site.id;
  const { writingBank } = await editorQuery(WritingBankDocument, { siteId, level: null, status: "DRAFT" });
  return (
    <div className="flex flex-col gap-6">
      <div>
        <p className="text-sm text-muted">{membership.site.name}</p>
        <h1 className="text-4xl font-extrabold tracking-tight">Writing Bank</h1>
        <p className="max-w-3xl text-muted">
          Questions for the website&apos;s Writing check, one level each. The local AI drafts them; you edit, approve or
          reject them. Open an approved question to add its hints and sample answers. Learners get a random approved
          question for their level; when a level has none, the website writes one live.
        </p>
      </div>
      <WritingBankAdmin siteId={siteId} initial={writingBank} />
    </div>
  );
}
