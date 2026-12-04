import { authorize } from "../auth/actor";
import { notFound } from "../errors";
import type { Resolvers } from "../generated/resolvers";
import * as auto from "../modules/lessons/auto";
import { siteOfLocalization } from "../modules/resources/editorial";

/** Auto Create Lesson (ADR 0029): owners and admins start it; the editor follows its writing. */
export const lessonsAutoResolvers: Resolvers = {
  Mutation: {
    autoCreateLesson: async (_, { input }, ctx) => {
      const actor = authorize(await ctx.actor(), input.siteId, "lessons.auto");
      return auto.autoCreateLesson(ctx.db, actor.user.id, input);
    },
    autoWriteLessonAgain: async (_, { localizationId }, ctx) => {
      const siteId = await siteOfLocalization(ctx.db, localizationId);
      if (!siteId) throw notFound("Resource");
      const actor = authorize(await ctx.actor(), siteId, "lessons.auto");
      return auto.autoWriteAgain(ctx.db, actor.user.id, localizationId);
    },
  },
  Revision: {
    autoWrite: (r, _, ctx) => auto.autoWriteState(ctx.db, r),
  },
};
