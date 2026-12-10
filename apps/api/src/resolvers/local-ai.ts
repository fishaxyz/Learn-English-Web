import { authorize } from "../auth/actor";
import type { Resolvers } from "../generated/resolvers";
import { asLocalAi } from "../modules/local-ai/service";

/** Local AI models (ADR 0043): owners and admins see and switch the models on this Mac, through the switcher. */
export const localAiResolvers: Resolvers = {
  Query: {
    localAi: async (_, { siteId }, ctx) => {
      authorize(await ctx.actor(), siteId, "local-ai.manage");
      return asLocalAi(await ctx.localAi.status());
    },
  },
  Mutation: {
    switchLocalModel: async (_, { siteId, slot, model }, ctx) => {
      const actor = authorize(await ctx.actor(), siteId, "local-ai.manage");
      ctx.log.info({ userId: actor.user.id, slot, model: model ?? null }, "local AI switch");
      return asLocalAi(await ctx.localAi.switchModel(slot, model ?? null));
    },
    downloadLocalModel: async (_, { siteId, model }, ctx) => {
      const actor = authorize(await ctx.actor(), siteId, "local-ai.manage");
      ctx.log.info({ userId: actor.user.id, model }, "local AI download");
      return asLocalAi(await ctx.localAi.download(model));
    },
  },
};
