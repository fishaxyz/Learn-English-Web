import { testDatabaseUrl } from "@english/database/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { relocate } from "../src/modules/translations/service";
import type { RichTextDocument } from "../src/modules/rich-text";
import { codeOf, createHarness, type Harness } from "./helpers";

// Word links (ADR 0020): after a translation, the worker (this test) links each translation's words and phrases to
// the English ones; links that don't fit their sentences are dropped, an editor's edit keeps the ones still there,
// and learners get them with the approved translations of the published lesson.

const CREATE = `mutation($input: CreateResourceInput!) { createResource(input: $input) { id localizations { id } } }`;
const CLAIM = (type: string) => `mutation { claimJob(types: ["${type}"]) { id payload claimToken } }`;
const COMPLETE = `mutation($job: ID!, $token: String!, $result: JobPayload!) { completeJob(jobId: $job, claimToken: $token, result: $result) }`;
const STATE = `query($id: ID!) { editorialResource(id: $id) { localizations { draft { lockVersion
  translations(locale: "vi") { linking sentences { source translation { id text status links { sourceStart sourceEnd targetStart targetEnd } } } } } } } }`;
const TRANSLATE = `mutation($loc: ID!) { translateDraft(localizationId: $loc, locale: "vi") }`;
const LINK = `mutation($loc: ID!, $redo: Boolean) { linkTranslations(localizationId: $loc, locale: "vi", redo: $redo) }`;
const APPROVE = `mutation($loc: ID!, $items: [TranslationApproval!]!) { approveTranslations(localizationId: $loc, items: $items) }`;
const PUBLISH_NOW = `mutation($id: ID!, $v: Int!) { publishNow(localizationId: $id, lockVersion: $v) { id } }`;
const PUBLIC = `query { resourceBySlug(kind: READING, slug: "linked") { ... on ReadingResource {
  translations { text links { sourceStart sourceEnd targetStart targetEnd } } } } }`;

const doc = (text: string): RichTextDocument => ({
  type: "doc",
  content: [{ type: "paragraph", attrs: { id: "para-1" }, content: [{ type: "text", text }] }],
});

type Link = { sourceStart: number; sourceEnd: number; targetStart: number; targetEnd: number };
type Job = { id: string; claimToken: string; payload: { items: { id: string; source: string; text: string }[] } };

const SOURCE = "Many species came to rely on darkness.";
const TEXT = "Nhiều loài đã phụ thuộc vào bóng tối.";
const span = (text: string, piece: string) => {
  const at = [...text.slice(0, text.indexOf(piece))].length;
  return [at, at + [...piece].length] as const;
};
const link = (en: string, tr: string): Link => {
  const [sourceStart, sourceEnd] = span(SOURCE, en);
  const [targetStart, targetEnd] = span(TEXT, tr);
  return { sourceStart, sourceEnd, targetStart, targetEnd };
};

describe("relocating links after an edit", () => {
  it("keeps the links whose words are still in the translation, wherever they moved", () => {
    const links = [link("rely on", "phụ thuộc vào"), link("darkness", "bóng tối"), link("species", "loài")];
    const edited = "Bóng tối: nhiều loài đã phụ thuộc vào nó."; // "bóng tối" is now "Bóng tối": not the same piece
    const kept = relocate(TEXT, edited, links);
    const chars = [...edited];
    expect(kept.map((l) => chars.slice(l.targetStart, l.targetEnd).join(""))).toEqual(["phụ thuộc vào", "loài"]);
  });
});

describe.skipIf(!testDatabaseUrl)("word links", () => {
  let h: Harness;
  let resourceId: string;
  let localizationId: string;
  beforeAll(async () => {
    h = await createHarness();
  }, 60_000);
  afterAll(async () => h?.drop());

  const owner = () => ({ token: h.people.ownerA.token });
  const draft = async () =>
    (
      (await h.gql(STATE, { id: resourceId }, owner())).data?.editorialResource as {
        localizations: {
          draft: {
            lockVersion: number;
            translations: {
              linking: boolean;
              sentences: { source: string; translation: { id: string; text: string; links: Link[] } | null }[];
            };
          };
        }[];
      }
    ).localizations[0]!.draft;
  const claim = async (type: string) => (await h.gql(CLAIM(type), {}, { worker: true })).data?.claimJob as Job | null;
  const complete = (job: { id: string; claimToken: string }, result: object) =>
    h.gql(COMPLETE, { job: job.id, token: job.claimToken, result }, { worker: true });

  it("links words after translating, keeping only links that fit both sentences", async () => {
    const created = await h.gql(
      CREATE,
      { input: { siteId: h.a.siteId, kind: "READING", slug: "linked", title: "Linked", body: doc(SOURCE) } },
      owner()
    );
    expect(created.errors).toBeUndefined();
    ({ id: resourceId } = created.data?.createResource as { id: string });
    localizationId = (created.data?.createResource as { localizations: { id: string }[] }).localizations[0]!.id;
    // Nothing to link before there are translations.
    expect(codeOf(await h.gql(LINK, { loc: localizationId }, owner()))).toBe("CONFLICT");

    await h.gql(TRANSLATE, { loc: localizationId }, owner());
    await complete((await claim("translations.translate"))!, {
      ai: true,
      items: [{ blockId: "para-1", start: 0, text: TEXT }],
    });
    // The links are drafted next, on their own.
    expect((await draft()).translations.linking).toBe(true);
    const job = (await claim("translations.align"))!;
    const [row] = job.payload.items;
    expect(job.payload.items).toEqual([{ id: row!.id, source: SOURCE, text: TEXT }]);
    const outside = { sourceStart: 0, sourceEnd: 99, targetStart: 0, targetEnd: 4 };
    expect(
      (await complete(job, { ai: true, items: [{ id: row!.id, pairs: [link("rely on", "phụ thuộc vào"), outside] }] }))
        .errors
    ).toBeUndefined();
    const t = (await draft()).translations;
    expect(t.linking).toBe(false);
    expect(t.sentences[0]!.translation!.links).toEqual([link("rely on", "phụ thuộc vào")]);

    // "Link words" again: every translation has links, so only a redo starts a job.
    expect(codeOf(await h.gql(LINK, { loc: localizationId }, owner()))).toBe("CONFLICT");
    expect((await h.gql(LINK, { loc: localizationId, redo: true }, owner())).data).toEqual({ linkTranslations: true });
    const again = (await claim("translations.align"))!;
    await complete(again, {
      ai: true,
      items: [{ id: row!.id, pairs: [link("species", "loài"), link("rely on", "phụ thuộc vào")] }],
    });
    expect((await draft()).translations.sentences[0]!.translation!.links).toEqual([
      link("species", "loài"),
      link("rely on", "phụ thuộc vào"),
    ]);
  });

  it("drops links made for a translation the editor has since changed", async () => {
    const id = (await draft()).translations.sentences[0]!.translation!.id;
    await h.gql(LINK, { loc: localizationId, redo: true }, owner());
    const stale = (await claim("translations.align"))!;
    // Meanwhile the editor rewrites and approves the translation; the links already there follow its words.
    const edited = "Nhiều loài sinh vật đã phụ thuộc vào bóng tối.";
    expect(
      (await h.gql(APPROVE, { loc: localizationId, items: [{ id, text: edited }] }, owner())).errors
    ).toBeUndefined();
    await complete(stale, { ai: true, items: [{ id, pairs: [link("darkness", "bóng tối")] }] });
    const links = (await draft()).translations.sentences[0]!.translation!.links;
    const chars = [...edited];
    expect(links.map((l) => chars.slice(l.targetStart, l.targetEnd).join(""))).toEqual(["loài", "phụ thuộc vào"]);
  });

  it("gives learners the links with the published, approved translations", async () => {
    // A link job still running when the lesson is published leaves the published version alone.
    await h.gql(LINK, { loc: localizationId, redo: true }, owner());
    const late = (await claim("translations.align"))!;
    const d = await draft();
    expect((await h.gql(PUBLISH_NOW, { id: localizationId, v: d.lockVersion }, owner())).errors).toBeUndefined();
    await complete(late, { ai: true, items: [{ id: late.payload.items[0]!.id, pairs: [] }] });
    const shown = (await h.gql(PUBLIC)).data?.resourceBySlug as { translations: { text: string; links: Link[] }[] };
    expect(shown.translations).toHaveLength(1);
    expect(shown.translations[0]!.links).toHaveLength(2);
  });
});
