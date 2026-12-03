import { WritingBankQuestionDocument } from "@english/graphql";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { WritingBankQuestionEditor } from "../../../../components/writing-bank-question";
import { editorQuery } from "../../../../lib/api";
import { can, getViewer, membershipFor } from "../../../../lib/viewer";

export const metadata: Metadata = { title: "Writing Bank question" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** One Writing Bank question (ADR 0027): its text, its hints in each language and its sample answers. */
export default async function WritingBankQuestion({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ site?: string }>;
}) {
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const viewer = await getViewer();
  const membership = membershipFor(viewer, (await searchParams).site);
  if (!can.bank(membership.role)) notFound();
  const siteId = membership.site.id;
  const { writingBankQuestion: question } = await editorQuery(WritingBankQuestionDocument, { siteId, id });
  if (!question) notFound();
  return (
    <div className="flex flex-col gap-6">
      <Link href="/writing-bank" className="self-start text-sm font-semibold text-accent hover:underline">
        ← Writing Bank
      </Link>
      <WritingBankQuestionEditor siteId={siteId} initial={question} />
    </div>
  );
}
