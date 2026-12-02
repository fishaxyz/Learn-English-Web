import type { Resolvers } from "../generated/resolvers";
import {
  hintLanguage,
  questionLevel,
  validOptionalQuestion,
  validQuestion,
  validText,
} from "../modules/writing/service";

export const writingResolvers: Resolvers = {
  Mutation: {
    checkWriting: async (_, args, ctx) => {
      const text = validText(args.text);
      ctx.limit("writing");
      return ctx.writing.check(text);
    },
    reviewWriting: async (_, args, ctx) => {
      const text = validText(args.text);
      const question = validOptionalQuestion(args.question);
      ctx.limit("writing");
      return ctx.writing.review(text, question);
    },
    rewriteWriting: async (_, args, ctx) => {
      const text = validText(args.text);
      const question = validOptionalQuestion(args.question);
      ctx.limit("writing");
      return ctx.writing.rewrite(text, question);
    },
    newWritingQuestion: async (_, { level }, ctx) => {
      ctx.limit("writingQuestion");
      return ctx.writing.question(questionLevel(level));
    },
    writingHints: async (_, args, ctx) => {
      const question = validQuestion(args.question);
      const language = hintLanguage(args.language);
      ctx.limit("writingQuestion");
      return ctx.writing.hints(question, questionLevel(args.level), language);
    },
  },
};
