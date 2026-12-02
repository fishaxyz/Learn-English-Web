import type { Resolvers } from "../generated/resolvers";
import { questionLevel, validQuestion, validWriting } from "../modules/writing/service";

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
    writingHints: async (_, args, ctx) => {
      const question = validQuestion(args.question);
      ctx.limit("writingQuestion");
      return ctx.writing.hints(question, questionLevel(args.level));
    },
  },
};
