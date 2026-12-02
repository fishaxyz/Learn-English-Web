import type { Resolvers } from "../generated/resolvers";
import { questionLevel, validWriting } from "../modules/writing/service";

export const writingResolvers: Resolvers = {
  Mutation: {
    checkWriting: async (_, args, ctx) => {
      const { text, question } = validWriting(args.text, args.question);
      ctx.limit("writing");
      return ctx.writing.check(text, question);
    },
    newWritingQuestion: async (_, { level }, ctx) => {
      ctx.limit("writingQuestion");
      return ctx.writing.question(questionLevel(level));
    },
  },
};
