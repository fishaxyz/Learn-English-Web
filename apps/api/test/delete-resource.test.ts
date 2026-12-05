import { schema } from "@english/database";
import { testDatabaseUrl } from "@english/database/testing";
import { and, eq, inArray } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { codeOf, createHarness, type Harness } from "./helpers";

// Deleting a lesson for good (ADR 0040).

const CREATE = `mutation($input: CreateResourceInput!) { createResource(input: $input) { id localizations { id draft { id } } } }`;
const PUBLISH_NOW = `mutation($id: ID!, $v: Int!) { publishNow(localizationId: $id, lockVersion: $v) { id } }`;
const ARCHIVE = `mutation($id: ID!) { archiveResource(resourceId: $id) { id } }`;
const DELETE = `mutation($id: ID!) { deleteResource(resourceId: $id) }`;
const CONFIRMED_DELETE = `mutation($id: ID!, $confirm: Boolean) { deleteResource(resourceId: $id, confirmPublished: $confirm) }`;
const EDITORIAL = `query($id: ID!) { editorialResource(id: $id) { id } }`;
const LESSON = `query($slug: String!) { resourceBySlug(kind: READING, slug: $slug) { title } }`;

/** The audit record of a lesson's deletion. */
const deletionOf = (h: Harness, id: string) =>
  h.t.db
    .select()
    .from(schema.auditEvents)
    .where(and(eq(schema.auditEvents.entityId, id), eq(schema.auditEvents.action, "resource.deleted")));

/** The database's own message, under the query builder's wrapper. */
const refusal = (work: Promise<unknown>) =>
  work.then(
    () => "allowed",
    (e: Error & { cause?: Error }) => e.cause?.message ?? e.message
  );

const body = (text: string) => ({
  type: "doc",
  content: [{ type: "paragraph", attrs: { id: "para-1" }, content: [{ type: "text", text }] }],
});

describe.skipIf(!testDatabaseUrl)("deleting a lesson", () => {
  let h: Harness;
  beforeAll(async () => {
    h = await createHarness();
  }, 60_000);
  afterAll(async () => {
    await h?.drop();
  });

  const owner = () => ({ token: h.people.ownerA.token });

  async function lesson(slug: string) {
    const r = await h.gql(
      CREATE,
      {
        input: {
          siteId: h.a.siteId,
          kind: "READING",
          slug,
          title: `Lesson ${slug}`,
          body: body("Rivers carry sand to the sea."),
          topicSlugs: ["business-economics"],
        },
      },
      { token: h.people.editorA.token }
    );
    expect(r.errors).toBeUndefined();
    const created = r.data?.createResource as { id: string; localizations: { id: string; draft: { id: string } }[] };
    return {
      id: created.id,
      localizationId: created.localizations[0]!.id,
      revisionId: created.localizations[0]!.draft.id,
    };
  }

  it("deletes a draft that was never published, with its parts, and records who did it", async () => {
    const l = await lesson("never-published");
    const r = await h.gql(DELETE, { id: l.id }, owner());
    expect(r.errors).toBeUndefined();
    expect(r.data?.deleteResource).toBe(l.id);

    expect((await h.gql(EDITORIAL, { id: l.id }, owner())).data?.editorialResource ?? null).toBeNull();
    expect(
      await h.t.db.select().from(schema.resourceRevisions).where(eq(schema.resourceRevisions.id, l.revisionId))
    ).toEqual([]);
    expect(
      await h.t.db.select().from(schema.revisionTopics).where(eq(schema.revisionTopics.revisionId, l.revisionId))
    ).toEqual([]);
    const [event] = await deletionOf(h, l.id);
    expect(event).toMatchObject({
      action: "resource.deleted",
      actorUserId: h.people.ownerA.userId,
      data: expect.objectContaining({
        title: "Lesson never-published",
        slugs: ["never-published"],
        wasPublished: false,
      }),
    });
    // Its address is free again.
    await lesson("never-published");
  });

  it("lets owners and admins delete, nobody else, and only on their own site", async () => {
    const l = await lesson("guarded");
    for (const who of [h.people.editorA, h.people.reviewerA, h.people.viewerA]) {
      expect(codeOf(await h.gql(DELETE, { id: l.id }, { token: who.token }))).toBe("FORBIDDEN");
    }
    expect(codeOf(await h.gql(DELETE, { id: l.id }))).toBe("UNAUTHENTICATED");
    // Another site's people get "not found", so they can't tell the lesson exists.
    const otherOwner = await h.editor(h.b.siteId, "OWNER");
    expect(codeOf(await h.gql(DELETE, { id: l.id }, { token: otherOwner.token }))).toBe("NOT_FOUND");
    expect(codeOf(await h.gql(DELETE, { id: l.id }, { token: h.people.editorB.token }))).toBe("NOT_FOUND");
    expect(await h.t.db.select().from(schema.resources).where(eq(schema.resources.id, l.id))).toHaveLength(1);

    const admin = await h.editor(h.a.siteId, "ADMIN");
    expect((await h.gql(DELETE, { id: l.id }, { token: admin.token })).errors).toBeUndefined();
    expect(codeOf(await h.gql(DELETE, { id: l.id }, { token: admin.token }))).toBe("NOT_FOUND");
  });

  it("deletes a live lesson only when that's confirmed, taking it off the site", async () => {
    const l = await lesson("was-live");
    expect((await h.gql(PUBLISH_NOW, { id: l.localizationId, v: 0 }, owner())).errors).toBeUndefined();
    expect((await h.gql(LESSON, { slug: "was-live" })).data?.resourceBySlug).toEqual({ title: "Lesson was-live" });

    for (const variables of [{ id: l.id }, { id: l.id, confirm: false }]) {
      const refused = await h.gql(CONFIRMED_DELETE, variables, owner());
      expect(codeOf(refused)).toBe("CONFLICT");
      expect(refused.errors?.[0]?.message).toMatch(/confirm/);
    }
    expect((await h.gql(LESSON, { slug: "was-live" })).data?.resourceBySlug).toEqual({ title: "Lesson was-live" });

    expect((await h.gql(CONFIRMED_DELETE, { id: l.id, confirm: true }, owner())).errors).toBeUndefined();
    expect((await h.gql(LESSON, { slug: "was-live" })).data?.resourceBySlug).toBeNull();
    expect(await h.t.db.select().from(schema.resources).where(eq(schema.resources.id, l.id))).toEqual([]);
    expect(
      await h.t.db.select().from(schema.resourceRevisions).where(eq(schema.resourceRevisions.id, l.revisionId))
    ).toEqual([]);
    const [event] = await deletionOf(h, l.id);
    expect(event?.data).toMatchObject({ wasPublished: true, wasLive: true });
  });

  it("asks for the same confirmation for an archived lesson, which was published before", async () => {
    const l = await lesson("was-archived");
    expect((await h.gql(PUBLISH_NOW, { id: l.localizationId, v: 0 }, owner())).errors).toBeUndefined();
    expect((await h.gql(ARCHIVE, { id: l.id }, owner())).errors).toBeUndefined();
    expect(codeOf(await h.gql(DELETE, { id: l.id }, owner()))).toBe("CONFLICT");
    expect((await h.gql(CONFIRMED_DELETE, { id: l.id, confirm: true }, owner())).errors).toBeUndefined();
    const [event] = await deletionOf(h, l.id);
    expect(event?.data).toMatchObject({ wasPublished: true, wasLive: false });
  });

  it("still keeps published revisions immutable outside a delete", async () => {
    const l = await lesson("still-frozen");
    expect((await h.gql(PUBLISH_NOW, { id: l.localizationId, v: 0 }, owner())).errors).toBeUndefined();
    expect(
      await refusal(h.t.db.delete(schema.resourceRevisions).where(eq(schema.resourceRevisions.id, l.revisionId)))
    ).toMatch(/immutable/);
    expect(
      await refusal(h.t.db.delete(schema.revisionTopics).where(eq(schema.revisionTopics.revisionId, l.revisionId)))
    ).toMatch(/immutable/);
    // Deleting the whole lesson behind the API's back is refused too: only its delete sets the flag.
    expect(await refusal(h.t.db.delete(schema.resources).where(eq(schema.resources.id, l.id)))).toMatch(/immutable/);
  });

  it("cancels the lesson's background work, and leaves other lessons' work alone", async () => {
    const doomed = await lesson("busy-lesson");
    const other = await lesson("other-lesson");
    const jobs = await h.t.db
      .insert(schema.jobs)
      .values([
        {
          siteId: h.a.siteId,
          type: "test.waiting",
          payloadJson: { revisionId: doomed.revisionId },
          idempotencyKey: "del-1",
        },
        {
          siteId: h.a.siteId,
          type: "test.running",
          status: "RUNNING",
          payloadJson: { revisionId: doomed.revisionId },
          idempotencyKey: "del-2",
        },
        {
          siteId: h.a.siteId,
          type: "test.waiting",
          payloadJson: { revisionId: other.revisionId },
          idempotencyKey: "del-3",
        },
      ])
      .returning({ id: schema.jobs.id });

    expect((await h.gql(DELETE, { id: doomed.id }, owner())).errors).toBeUndefined();
    const after = await h.t.db
      .select({ id: schema.jobs.id, status: schema.jobs.status, lastError: schema.jobs.lastError })
      .from(schema.jobs)
      .where(
        inArray(
          schema.jobs.id,
          jobs.map((j) => j.id)
        )
      );
    const byId = new Map(after.map((j) => [j.id, j]));
    expect(byId.get(jobs[0]!.id)).toMatchObject({ status: "CANCELLED", lastError: "The lesson was deleted" });
    expect(byId.get(jobs[1]!.id)).toMatchObject({ status: "CANCELLED" });
    expect(byId.get(jobs[2]!.id)).toMatchObject({ status: "QUEUED" });
  });
});
