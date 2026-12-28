import { authorize } from "../auth/actor";
import type { Resolvers, SentenceTopic } from "../generated/resolvers";
import { SENTENCE_TOPICS } from "../modules/writing/build-sentence";
import * as sentences from "../modules/writing/sentence-bank";

/** The topic's GraphQL name for a stored key ("daily-life" → DAILY_LIFE). */
const topicOf = (key: string) =>
  (Object.entries(SENTENCE_TOPICS).find(([, k]) => k === key)?.[0] ?? "DAILY_LIFE") as SentenceTopic;

/** The sentence bank (ADR 0048): admins have the AI draft "Build a sentence" prompts and approve them. */
export const sentenceBankResolvers: Resolvers = {
  SentenceBankOverview: { restingUntil: (_, __, ctx) => ctx.workerRest.until() },
  Query: {
    sentenceBank: async (_, { siteId, level, topic, status }, ctx) => {
      authorize(await ctx.actor(), siteId, "writing.bank");
      const o = await sentences.overview(ctx.db, siteId, {
        level,
        topic: topic ? SENTENCE_TOPICS[topic] : null,
        status,
      });
      return {
        ...o,
        counts: o.counts.map((c) => ({ ...c, topic: topicOf(c.topic) })),
        prompts: o.prompts.map((p) => ({ ...p, topic: topicOf(p.topic) })),
      };
    },
  },
  Mutation: {
    generateSentencePrompts: async (_, { siteId, level, topic, count }, ctx) => {
      const actor = authorize(await ctx.actor(), siteId, "writing.bank");
      return sentences.generate(ctx.db, actor.user.id, siteId, level, SENTENCE_TOPICS[topic], count);
    },
    updateSentencePrompt: async (_, { siteId, id, prompt, answer, topic }, ctx) => {
      const actor = authorize(await ctx.actor(), siteId, "writing.bank");
      const p = await sentences.update(ctx.db, actor.user.id, siteId, id, {
        prompt,
        answer,
        topic: SENTENCE_TOPICS[topic],
      });
      return { ...p, topic: topicOf(p.topic) };
    },
    setSentencePromptStatus: async (_, { siteId, ids, status }, ctx) => {
      const actor = authorize(await ctx.actor(), siteId, "writing.bank");
      return sentences.setStatus(ctx.db, actor.user.id, siteId, ids, status);
    },
    deleteSentencePrompts: async (_, { siteId, ids }, ctx) => {
      const actor = authorize(await ctx.actor(), siteId, "writing.bank");
      return sentences.remove(ctx.db, actor.user.id, siteId, ids);
    },
  },
};
