"use server";

import {
  ApplyTranslationDocument,
  CreateResourceDocument,
  SlugAvailabilityDocument,
  type CefrLevel,
} from "@english/graphql";
import { redirect } from "next/navigation";
import { z } from "zod";
import { editorMutation, editorQuery, explain } from "../../../../lib/api";

export type CreateResult = { message: string };

const LEVELS = ["A1", "A2", "B1", "B2", "C1", "C2"] as const;

/** What the New reading page sends: step 1, the script (the API checks everything again). */
const newLesson = z.object({
  siteId: z.string().uuid(),
  slug: z.string().max(120),
  title: z.string().max(200),
  summary: z.string().max(1000),
  level: z.enum(LEVELS).or(z.literal("")),
  topicSlugs: z.array(z.string().max(80)).max(20),
  body: z.unknown(),
  /** The translation languages (ADR 0034). */
  translationLocales: z
    .array(z.enum(["vi", "fr", "de"]))
    .max(3)
    .default(["vi"]),
  /** The web address was made from the title (not typed): if it's taken, a free one ("-2") is used instead. */
  autoSlug: z.boolean().default(false),
});
export type NewLesson = z.input<typeof newLesson>;

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;

/** While the editor types: is this web address already used on the site, and what's a free one like it? */
export async function slugStatus(siteId: string, slug: string): Promise<{ taken: boolean; suggestion: string | null }> {
  if (!SLUG.test(slug) || slug.length > 120) return { taken: false, suggestion: null };
  try {
    const { slugAvailability: r } = await editorQuery(SlugAvailabilityDocument, { siteId, slug });
    return { taken: !r.available, suggestion: r.available ? null : r.suggestion };
  } catch {
    return { taken: false, suggestion: null }; // the save itself will say if it's taken
  }
}

/**
 * Saves the new reading as a draft, then opens its Vocabulary step; or, with `apply` (the Translation section's Apply,
 * ADR 0035), starts its translation and grammar too and opens its Script step to watch them being made.
 */
export async function createLesson(raw: NewLesson, apply = false): Promise<CreateResult> {
  const parsed = newLesson.safeParse(raw);
  if (!parsed.success) return { message: "Something in the form isn't valid. Check the fields and try again." };
  const input = parsed.data;
  let slug = input.slug.trim();
  if (input.autoSlug) {
    try {
      slug = (await editorQuery(SlugAvailabilityDocument, { siteId: input.siteId, slug })).slugAvailability.suggestion;
    } catch {
      // keep it: the create below says if it's taken
    }
  }

  let id: string;
  let localizationId: string | undefined;
  try {
    const created = (
      await editorMutation(CreateResourceDocument, {
        input: {
          siteId: input.siteId,
          kind: "READING",
          slug,
          title: input.title.trim(),
          summary: input.summary.trim() || null,
          cefrLevel: (input.level || null) as CefrLevel | null,
          topicSlugs: input.topicSlugs,
          body: input.body ?? null,
          translationLocales: input.translationLocales,
        },
      })
    ).createResource;
    id = created.id;
    localizationId = created.localizations[0]?.id;
  } catch (error) {
    return { message: explain(error) };
  }
  if (!apply) redirect(`/lessons/${id}?step=vocabulary`); // saved: on to step 2, the vocabulary
  try {
    if (localizationId)
      await editorMutation(ApplyTranslationDocument, { localizationId, locales: input.translationLocales });
  } catch {
    // The lesson is saved: its Script step says nothing was made yet, with Apply to try again.
  }
  redirect(`/lessons/${id}?step=script#translation-choice`);
}
