import { authorize } from "../auth/actor";
import type { Resolvers } from "../generated/resolvers";
import * as bank from "../modules/writing/bank";

/** The writing bank (ADR 0027): admins make and approve questions; learners get approved ones. */
export const writingBankResolvers: Resolvers = {
  WritingBankOverview: { restingUntil: (_, __, ctx) => ctx.workerRest.until() },
  WritingBankQuestion: { restingUntil: (_, __, ctx) => ctx.workerRest.until() },
  Query: {
    writingBank: async (_, { siteId, level, status, noHintsIn, noSamples }, ctx) => {
      authorize(await ctx.actor(), siteId, "writing.bank");
      return bank.overview(ctx.db, siteId, { level, status, noHintsIn, noSamples });
    },
    writingBankQuestion: async (_, { siteId, id }, ctx) => {
      authorize(await ctx.actor(), siteId, "writing.bank");
      return bank.question(ctx.db, siteId, id).catch((error: { extensions?: { code?: string } }) => {
        if (error.extensions?.code === "NOT_FOUND") return null;
        throw error;
      });
    },
    randomWritingQuestion: async (_, { level, language, exclude }, ctx) => {
      const site = await ctx.site();
      return bank.randomQuestion(ctx.db, site.id, level, language, exclude);
    },
    writingQuestion: async (_, { id, language }, ctx) => {
      const site = await ctx.site();
      return bank.questionById(ctx.db, site.id, id, language);
    },
    writingQuestions: async (_, { level }, ctx) => {
      const site = await ctx.site();
      return bank.listQuestions(ctx.db, site.id, level);
    },
  },
  Mutation: {
    generateWritingQuestions: async (_, { siteId, level, count, topic, auto }, ctx) => {
      const actor = authorize(await ctx.actor(), siteId, "writing.bank");
      return bank.generateQuestions(ctx.db, actor.user.id, siteId, level, count, topic, auto);
    },
    updateWritingQuestion: async (_, { siteId, id, text, topic }, ctx) => {
      const actor = authorize(await ctx.actor(), siteId, "writing.bank");
      return bank.updateQuestion(ctx.db, actor.user.id, siteId, id, text, topic);
    },
    setWritingQuestionStatus: async (_, { siteId, id, status }, ctx) => {
      const actor = authorize(await ctx.actor(), siteId, "writing.bank");
      return bank.setStatus(ctx.db, actor.user.id, siteId, id, status);
    },
    batchWritingQuestions: async (_, { siteId, ids, action, locales }, ctx) => {
      const actor = authorize(await ctx.actor(), siteId, "writing.bank");
      return bank.batch(ctx.db, actor.user.id, siteId, ids, action, locales);
    },
    deleteWritingQuestion: async (_, { siteId, id }, ctx) => {
      const actor = authorize(await ctx.actor(), siteId, "writing.bank");
      return bank.deleteQuestion(ctx.db, actor.user.id, siteId, id);
    },
    generateWritingHints: async (_, { siteId, id, locale }, ctx) => {
      const actor = authorize(await ctx.actor(), siteId, "writing.bank");
      return bank.generateHints(ctx.db, actor.user.id, siteId, id, locale);
    },
    approveWritingHints: async (_, { siteId, id, locale, hints }, ctx) => {
      const actor = authorize(await ctx.actor(), siteId, "writing.bank");
      return bank.approveHints(ctx.db, actor.user.id, siteId, id, locale, hints);
    },
    generateWritingSamples: async (_, { siteId, id }, ctx) => {
      const actor = authorize(await ctx.actor(), siteId, "writing.bank");
      return bank.generateSamples(ctx.db, actor.user.id, siteId, id);
    },
    approveWritingSamples: async (_, { siteId, id, samples }, ctx) => {
      const actor = authorize(await ctx.actor(), siteId, "writing.bank");
      return bank.approveSamples(ctx.db, actor.user.id, siteId, id, samples);
    },
  },
};
