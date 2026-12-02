import type { Resolvers } from "../generated/resolvers";
import { validSentence } from "../modules/writing/service";

export const writingResolvers: Resolvers = {
  Mutation: {
    checkSentence: async (_, { text }, ctx) => {
      const sentence = validSentence(text);
      ctx.limit("writing");
      return ctx.writing(sentence);
    },
  },
};
