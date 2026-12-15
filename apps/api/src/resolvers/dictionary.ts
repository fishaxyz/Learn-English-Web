import { authorize } from "../auth/actor";
import { makeDetails } from "../modules/dictionary/details";
import { addWordBank } from "../modules/dictionary/word-bank";
import type { GraphQLContext } from "../context";
import type { Resolvers } from "../generated/resolvers";
import * as dictionary from "../modules/dictionary/service";
import { searchDictionary } from "../modules/dictionary/search";

/** The Quick dictionary (ADR 0014): cards for learners, the admin page for editors. */
type Entry = NonNullable<Awaited<ReturnType<typeof dictionary.entryById>>>;

const translations = (e: Entry) =>
  Object.entries(e.translations).map(([language, t]) => ({
    language,
    text: t.text,
    source: t.source.toUpperCase(),
  }));

async function audio(ctx: GraphQLContext, e: Entry) {
  const keys = await dictionary.audioKeys(ctx.db, e);
  const link = (id: string | null, key: string | null) =>
    id && key ? ctx.storage.wordUrl(id, key.split(".").pop() ?? "mp3") : null;
  return { audioUk: link(e.audioUkAssetId, keys.uk), audioUs: link(e.audioUsAssetId, keys.us) };
}

const view = async (ctx: GraphQLContext, e: Entry) => ({
  ...e,
  translations: translations(e),
  ...(await audio(ctx, e)),
});

export const dictionaryResolvers: Resolvers = {
  Query: {
    dictionarySearch: async (_, { query, ours, first }, ctx) => {
      ctx.limit("search");
      const site = await ctx.site();
      const words = await searchDictionary(ctx.db, site.id, query, { ours: ours ?? false, first: first ?? 30 });
      const keys = await dictionary.assetKeys(
        ctx.db,
        words.flatMap((w) => [w.audioUkAssetId, w.audioUsAssetId])
      );
      const link = (id: string | null) => {
        const key = id ? keys.get(id) : undefined;
        return id && key ? ctx.storage.wordUrl(id, key.split(".").pop() ?? "mp3") : null;
      };
      return words.map((w) => ({
        ...w,
        translations: Object.entries(w.translations).map(([language, t]) => ({
          language,
          text: t.text,
          source: t.source.toUpperCase(),
        })),
        audioUk: link(w.audioUkAssetId),
        audioUs: link(w.audioUsAssetId),
      }));
    },
    dictionaryEntry: async (_, { id }, ctx) => {
      const site = await ctx.site();
      const entry = await dictionary.entryById(ctx.db, site.id, id);
      return entry ? view(ctx, entry) : null;
    },
    dictionaryOverview: async (_, { siteId }, ctx) => {
      authorize(await ctx.actor(), siteId, "content.read");
      return dictionary.overview(ctx.db, siteId);
    },
    dictionaryEntries: async (_, { siteId, search, first }, ctx) => {
      authorize(await ctx.actor(), siteId, "content.read");
      const rows = await dictionary.searchEntries(ctx.db, siteId, search ?? "", first ?? 50);
      return Promise.all(rows.map((e) => view(ctx, e)));
    },
  },
  Mutation: {
    updateDictionaryEntry: async (_, { siteId, id, input }, ctx) => {
      const actor = authorize(await ctx.actor(), siteId, "content.write");
      return view(ctx, await dictionary.updateEntry(ctx.db, actor.user.id, siteId, id, input));
    },
    revoiceDictionaryEntries: async (_, { siteId, ids, all }, ctx) => {
      const actor = authorize(await ctx.actor(), siteId, "content.write");
      await dictionary.ensureVoices(ctx.db, siteId, ctx.voices);
      return dictionary.revoice(ctx.db, actor.user.id, siteId, all ? "all" : (ids ?? []));
    },
    setDictionaryVoices: async (_, { siteId, voiceUk, voiceUs }, ctx) => {
      const actor = authorize(await ctx.actor(), siteId, "content.write");
      return dictionary.setVoices(ctx.db, ctx.voices, actor.user.id, siteId, voiceUk, voiceUs);
    },
    resumeDictionaryVoicing: async (_, { siteId }, ctx) => {
      const actor = authorize(await ctx.actor(), siteId, "content.write");
      await dictionary.ensureVoices(ctx.db, siteId, ctx.voices);
      return dictionary.resumeVoicing(ctx.db, actor.user.id, siteId);
    },
    makeDictionaryDetails: async (_, { siteId, entryId, retryFailed, approve }, ctx) => {
      const actor = authorize(await ctx.actor(), siteId, "content.write");
      return makeDetails(ctx.db, actor.user.id, siteId, {
        ...(entryId ? { entryId } : {}),
        retryFailed: retryFailed ?? false,
        approve: approve ?? 0,
      });
    },
    addDictionaryWordBank: async (_, { siteId }, ctx) => {
      const actor = authorize(await ctx.actor(), siteId, "content.write");
      // New words are voiced in the site's voices: a site gets its first ones here.
      await dictionary.ensureVoices(ctx.db, siteId, ctx.voices);
      return addWordBank(ctx.db, actor.user.id, siteId);
    },
    addDictionaryWordsFromPublished: async (_, { siteId }, ctx) => {
      const actor = authorize(await ctx.actor(), siteId, "content.write");
      await dictionary.ensureVoices(ctx.db, siteId, ctx.voices);
      return dictionary.addWordsFromPublished(ctx.db, actor.user.id, siteId);
    },
  },
  ReadingResource: {
    words: (p, _, ctx) => dictionary.lessonWords(ctx.db, p.revision.id),
  },
};
