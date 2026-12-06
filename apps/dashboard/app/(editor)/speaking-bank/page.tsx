import { SpeakingBankDocument } from "@english/graphql";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { SpeakingBankAdmin } from "../../../components/speaking-bank";
import { editorQuery } from "../../../lib/api";
import { can, getViewer, membershipFor } from "../../../lib/viewer";

export const metadata: Metadata = { title: "Speaking Bank" };

/** The Speaking Bank (ADR 0042): questions for the website's Speaking page, made by Qwen3-14B, approved here. */
export default async function SpeakingBank({ searchParams }: { searchParams: Promise<{ site?: string }> }) {
  const viewer = await getViewer();
  const { site } = await searchParams;
  const membership = membershipFor(viewer, site);
  if (!can.bank(membership.role)) notFound();
  const siteId = membership.site.id;
  const { speakingBank } = await editorQuery(SpeakingBankDocument, {
    siteId,
    level: null,
    part: null,
    status: "DRAFT",
  });
  return (
    <div className="flex flex-col gap-6">
      <div>
        <p className="text-sm text-muted">{membership.site.name}</p>
        <h1 className="text-4xl font-extrabold tracking-tight">Speaking Bank</h1>
        <p className="max-w-3xl text-muted">
          Questions for the website&apos;s Speaking page, by level and part: Part 1 short everyday questions, Part 2 a
          &ldquo;talk about…&rdquo; card, Part 3 a discussion. The local AI (Qwen3-14B) drafts them; you edit, approve or
          reject them. An approved question gets a natural and an academic sample answer, which you check and approve.
          Learners only see approved questions and approved answers.
        </p>
      </div>
      <SpeakingBankAdmin siteId={siteId} initial={speakingBank} />
    </div>
  );
}
