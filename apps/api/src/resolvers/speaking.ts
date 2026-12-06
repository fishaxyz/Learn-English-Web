import { authorize } from "../auth/actor";
import type { Resolvers } from "../generated/resolvers";
import * as bank from "../modules/speaking/bank";

/** The speaking bank (ADR 0042): admins make and approve questions and sample answers; learners get approved ones. */
export const speakingResolvers: Resolvers = {
  SpeakingBankOverview: { restingUntil: (_, __, ctx) => ctx.workerRest.until() },
  Query: {
    speakingBank: async (_, { siteId, level, part, status }, ctx) => {
      authorize(await ctx.actor(), siteId, "speaking.bank");
      return bank.overview(ctx.db, siteId, { level, part, status });
    },
    speakingBankQuestion: async (_, { siteId, id }, ctx) => {
      authorize(await ctx.actor(), siteId, "speaking.bank");
      return bank.question(ctx.db, siteId, id).catch((error: { extensions?: { code?: string } }) => {
        if (error.extensions?.code === "NOT_FOUND") return null;
        throw error;
      });
    },
    randomSpeakingQuestion: async (_, { level, part, exclude }, ctx) => {
      const site = await ctx.site();
      return bank.randomQuestion(ctx.db, site.id, level, part, exclude);
    },
    speakingQuestion: async (_, { id }, ctx) => {
      const site = await ctx.site();
      return bank.questionById(ctx.db, site.id, id);
    },
    speakingQuestions: async (_, { level, part }, ctx) => {
      const site = await ctx.site();
      return bank.listQuestions(ctx.db, site.id, level, part);
    },
  },
  Mutation: {
    generateSpeakingQuestions: async (_, { siteId, level, part, count, topic, auto }, ctx) => {
      const actor = authorize(await ctx.actor(), siteId, "speaking.bank");
      return bank.generateQuestions(ctx.db, actor.user.id, siteId, level, part, count, topic, auto);
    },
    updateSpeakingQuestion: async (_, { siteId, id, text, prompts, topic }, ctx) => {
      const actor = authorize(await ctx.actor(), siteId, "speaking.bank");
      return bank.updateQuestion(ctx.db, actor.user.id, siteId, id, text, prompts, topic);
    },
    setSpeakingQuestionStatus: async (_, { siteId, id, status }, ctx) => {
      const actor = authorize(await ctx.actor(), siteId, "speaking.bank");
      return bank.setStatus(ctx.db, actor.user.id, siteId, id, status);
    },
    deleteSpeakingQuestion: async (_, { siteId, id }, ctx) => {
      const actor = authorize(await ctx.actor(), siteId, "speaking.bank");
      return bank.deleteQuestion(ctx.db, actor.user.id, siteId, id);
    },
    generateSpeakingSamples: async (_, { siteId, id }, ctx) => {
      const actor = authorize(await ctx.actor(), siteId, "speaking.bank");
      return bank.generateSamples(ctx.db, actor.user.id, siteId, id);
    },
    approveSpeakingSamples: async (_, { siteId, id, samples }, ctx) => {
      const actor = authorize(await ctx.actor(), siteId, "speaking.bank");
      return bank.approveSamples(ctx.db, actor.user.id, siteId, id, samples);
    },
  },
};
