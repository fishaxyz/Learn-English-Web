import { authorize } from "../auth/actor";
import type { GraphQLContext } from "../context";
import type { Resolvers } from "../generated/resolvers";
import { notFound } from "../errors";
import * as bank from "../modules/speaking/bank";
import { questionLevel, validIdeas } from "../modules/writing/service";

type WithRaw = { raw: Parameters<typeof bank.voiceOf>[2] };
/** A question with its voice's links: short-lived for admins, lasting (and only matching answers) for learners. */
const withVoice = async <T extends WithRaw>(ctx: GraphQLContext, q: T, learner = false) => ({
  ...q,
  voice: await bank.voiceOf(ctx.db, ctx.storage, q.raw, learner),
});

/** The speaking bank (ADR 0042): admins make and approve questions and sample answers; learners get approved ones. */
export const speakingResolvers: Resolvers = {
  SpeakingBankOverview: { restingUntil: (_, __, ctx) => ctx.workerRest.until() },
  Query: {
    speakingBank: async (_, { siteId, level, part, status }, ctx) => {
      authorize(await ctx.actor(), siteId, "speaking.bank");
      const found = await bank.overview(ctx.db, siteId, { level, part, status });
      return { ...found, questions: await Promise.all(found.questions.map((q) => withVoice(ctx, q))) };
    },
    speakingBankQuestion: async (_, { siteId, id }, ctx) => {
      authorize(await ctx.actor(), siteId, "speaking.bank");
      return bank.question(ctx.db, siteId, id).then(
        (q) => withVoice(ctx, q),
        (error: { extensions?: { code?: string } }) => {
          if (error.extensions?.code === "NOT_FOUND") return null;
          throw error;
        }
      );
    },
    randomSpeakingQuestion: async (_, { level, part, exclude }, ctx) => {
      const site = await ctx.site();
      const q = await bank.randomQuestion(ctx.db, site.id, level, part, exclude);
      return q ? withVoice(ctx, q, true) : null;
    },
    speakingQuestion: async (_, { id }, ctx) => {
      const site = await ctx.site();
      const q = await bank.questionById(ctx.db, site.id, id);
      return q ? withVoice(ctx, q, true) : null;
    },
    speakingQuestions: async (_, { level, part }, ctx) => {
      const site = await ctx.site();
      return bank.listQuestions(ctx.db, site.id, level, part);
    },
  },
  Mutation: {
    buildSpeakingAnswer: async (_, { questionId, ideas }, ctx) => {
      const lines = validIdeas(ideas);
      const site = await ctx.site();
      const q = await bank.questionById(ctx.db, site.id, questionId);
      if (!q) throw notFound("Question");
      ctx.limit("speakingAnswer");
      return ctx.writing.speakingAnswer({
        question: q.text,
        prompts: q.prompts,
        level: questionLevel(q.level),
        part: Number(q.part.slice(-1)) as 1 | 2 | 3,
        ideas: lines,
      });
    },
    generateSpeakingQuestions: async (_, { siteId, level, part, count, topic, auto }, ctx) => {
      const actor = authorize(await ctx.actor(), siteId, "speaking.bank");
      return bank.generateQuestions(ctx.db, actor.user.id, siteId, level, part, count, topic, auto);
    },
    importSpeakingQuestions: async (_, { siteId, level, part, topic, questions }, ctx) => {
      const actor = authorize(await ctx.actor(), siteId, "speaking.bank");
      return bank.importQuestions(ctx.db, actor.user.id, siteId, level, part, topic, questions);
    },
    updateSpeakingHints: async (_, { siteId, id, hints }, ctx) => {
      const actor = authorize(await ctx.actor(), siteId, "speaking.bank");
      return withVoice(ctx, await bank.updateHints(ctx.db, actor.user.id, siteId, id, hints));
    },
    updateSpeakingQuestion: async (_, { siteId, id, text, prompts, topic }, ctx) => {
      const actor = authorize(await ctx.actor(), siteId, "speaking.bank");
      return withVoice(ctx, await bank.updateQuestion(ctx.db, actor.user.id, siteId, id, text, prompts, topic));
    },
    setSpeakingQuestionStatus: async (_, { siteId, id, status }, ctx) => {
      const actor = authorize(await ctx.actor(), siteId, "speaking.bank");
      return withVoice(ctx, await bank.setStatus(ctx.db, actor.user.id, siteId, id, status));
    },
    deleteSpeakingQuestion: async (_, { siteId, id }, ctx) => {
      const actor = authorize(await ctx.actor(), siteId, "speaking.bank");
      return bank.deleteQuestion(ctx.db, actor.user.id, siteId, id);
    },
    generateSpeakingSamples: async (_, { siteId, id, set }, ctx) => {
      const actor = authorize(await ctx.actor(), siteId, "speaking.bank");
      return bank.generateSamples(ctx.db, actor.user.id, siteId, id, set ?? null);
    },
    approveSpeakingSamples: async (_, { siteId, id, samples }, ctx) => {
      const actor = authorize(await ctx.actor(), siteId, "speaking.bank");
      return withVoice(ctx, await bank.approveSamples(ctx.db, actor.user.id, siteId, id, samples));
    },
    generateSpeakingTranslations: async (_, { siteId, id, locales }, ctx) => {
      const actor = authorize(await ctx.actor(), siteId, "speaking.bank");
      return bank.generateTranslations(ctx.db, actor.user.id, siteId, id, locales);
    },
    updateSpeakingTranslation: async (_, { siteId, id, locale, set, kind, text }, ctx) => {
      const actor = authorize(await ctx.actor(), siteId, "speaking.bank");
      return withVoice(ctx, await bank.updateTranslation(ctx.db, actor.user.id, siteId, id, locale, set, kind, text));
    },
    generateSpeakingVoice: async (_, { siteId, id, voiceId }, ctx) => {
      const actor = authorize(await ctx.actor(), siteId, "speaking.bank");
      return bank.generateVoice(ctx.db, ctx.voices, actor.user.id, siteId, id, voiceId);
    },
  },
};
