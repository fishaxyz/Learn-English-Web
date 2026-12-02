import { DictionaryEntriesDocument, DictionaryOverviewDocument, VoiceCatalogDocument } from "@english/graphql";
import type { Metadata } from "next";
import { DictionaryAdmin } from "../../../components/dictionary-admin";
import { editorQuery } from "../../../lib/api";
import { can, getViewer, membershipFor } from "../../../lib/viewer";

export const metadata: Metadata = { title: "Quick dictionary" };

/** The Quick dictionary (ADR 0014): the site's shared dictionary, its voices and the ElevenLabs credit check. */
export default async function QuickDictionary({ searchParams }: { searchParams: Promise<{ site?: string }> }) {
  const viewer = await getViewer();
  const { site } = await searchParams;
  const membership = membershipFor(viewer, site);
  const siteId = membership.site.id;
  const [overview, entries, catalog] = await Promise.all([
    editorQuery(DictionaryOverviewDocument, { siteId }),
    editorQuery(DictionaryEntriesDocument, { siteId, search: "", first: 50 }),
    editorQuery(VoiceCatalogDocument, { siteId }).catch(() => null),
  ]);
  return (
    <div className="flex flex-col gap-6">
      <div>
        <p className="text-sm text-muted">{membership.site.name}</p>
        <h1 className="text-4xl font-extrabold tracking-tight">Quick dictionary</h1>
        <p className="max-w-3xl text-muted">
          One dictionary for the whole website. When a lesson is published, its new words are added here (meanings from
          Wiktionary, missing Vietnamese drafted by the local AI) and voiced once in a UK and a US voice. Learners tap a
          word in an article to see its card.
        </p>
      </div>
      <DictionaryAdmin
        siteId={siteId}
        editable={can.write(membership.role)}
        initialOverview={overview.dictionaryOverview}
        initialEntries={entries.dictionaryEntries}
        voices={catalog?.voiceCatalog.voices ?? []}
      />
    </div>
  );
}
