import type { Resolvers } from "../generated/resolvers";
import { SENTENCE_TOPICS, validPrompt, validSentence } from "../modules/writing/build-sentence";
import { randomPrompts } from "../modules/writing/sentence-bank";
import { CHAT_TOPICS, chatHistory, validChatMessage } from "../modules/writing/chat";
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
    newSentencePrompts: async (_, { level, topic, exclude }, ctx) => {
      ctx.limit("writingQuestion");
      // Approved bank prompts first (ADR 0048); the AI writes them live only when the bank has none.
      const site = await ctx.site();
      // No topic: every topic mixed; written live, a random one.
      const chosen = topic ? SENTENCE_TOPICS[topic] : null;
      const banked = await randomPrompts(ctx.db, site.id, level, chosen, exclude);
      if (banked.length) return banked;
      const keys = Object.values(SENTENCE_TOPICS);
      const live = chosen ?? keys[Math.floor(Math.random() * keys.length)] ?? "daily_life";
      return (await ctx.writing.sentencePrompts(level, live)).map((p) => ({ ...p, id: null }));
    },
    checkBuiltSentence: async (_, args, ctx) => {
      const prompt = validPrompt(args.prompt);
      const sentence = validSentence(args.sentence);
      ctx.limit("writing");
      return ctx.writing.checkBuilt(prompt, sentence);
    },
    chatTurn: async (_, args, ctx) => {
      const message = validChatMessage(args.message);
      ctx.limit("chat");
      const history = chatHistory(args.history);
      return ctx.writing.chat({ level: args.level, topic: CHAT_TOPICS[args.topic], history, message });
    },
    writingHints: async (_, args, ctx) => {
      const question = validQuestion(args.question);
      const language = hintLanguage(args.language);
      ctx.limit("writingQuestion");
      return ctx.writing.hints(question, questionLevel(args.level), language);
    },
  },
};
