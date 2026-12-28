import { AppError, notFound } from "../errors";
import * as sentences from "../modules/writing/sentence-bank";
import { completeDetailsJob, DETAILS_JOB } from "../modules/dictionary/details";
import type { GraphQLContext } from "../context";
import { authorize } from "../auth/actor";
import type { Resolvers } from "../generated/resolvers";
import type { AudioTrackModel, RevisionModel } from "../models";
import * as audio from "../modules/audio/service";
import { claimJob, heldJob, jobTypeOf, renewLease } from "../modules/jobs/service";
import { completeQuestionJob, QUESTIONS_JOB } from "../modules/assessment/suggestions";
import { completeSuggestJob, VOCAB_JOB } from "../modules/lexicon/suggestions";
import { ANALYSE_JOB, completeAnalyseJob } from "../modules/analysis/service";
import { completeTranslateJob, TRANSLATE_JOB } from "../modules/translations/service";
import { CHUNK_JOB, completeChunkJob } from "../modules/translations/chunks";
import { CHUNK_LINK_JOB, completeChunkLinkJob } from "../modules/translations/chunk-links";
import * as bank from "../modules/writing/bank";
import * as speaking from "../modules/speaking/bank";
import { completeWriteJob, WRITE_JOB } from "../modules/lessons/auto";

const MAX_CLAIM_TYPES = 30;
import { siteOfLocalization } from "../modules/resources/editorial";
import * as dictionary from "../modules/dictionary/service";
import type { RichTextDocument } from "../modules/rich-text";
import { trackLabel } from "../modules/tts/voices";
import { completeLexiconJob, LEXICON_JOB } from "../modules/lexical-items/suggest";
import { prepareNext } from "../modules/translations/prepare";
import { tagsForResource } from "../modules/revalidate";

type Completer = (
  tx: Parameters<typeof completeChunkJob>[0],
  job: Parameters<typeof completeChunkJob>[1],
  result: unknown
) => Promise<boolean>;
/** The jobs of the automatic translation and grammar, each followed by the next step (ADR 0033). */
const PREPARATION_STEPS: Record<string, { name: "translate" | "analysis" | "chunks" | "links"; complete: Completer }> =
  {
    [TRANSLATE_JOB]: { name: "translate", complete: completeTranslateJob },
    [ANALYSE_JOB]: { name: "analysis", complete: completeAnalyseJob },
    [CHUNK_JOB]: { name: "chunks", complete: completeChunkJob },
    [CHUNK_LINK_JOB]: { name: "links", complete: completeChunkLinkJob },
  };

const worker = (ctx: GraphQLContext) => {
  if (!ctx.isWorker) throw new AppError("FORBIDDEN", "Only the worker can do that");
};

const URL_TTL_SECONDS = 6 * 60 * 60;

/** The tracks learners may hear: approved, with a file. */
export async function publicTracks(ctx: GraphQLContext, revision: RevisionModel) {
  return (await ctx.loaders.audioTracksByRevision.load(revision.id)).filter(
    (t) => t.status === "APPROVED" && t.assetId
  );
}

async function onTrack(ctx: GraphQLContext, trackId: string) {
  const siteId = await audio.siteOfTrack(ctx.db, trackId);
  if (!siteId) throw notFound("Voice-over");
  return authorize(await ctx.actor(), siteId, "content.write").user.id;
}

export const audioResolvers: Resolvers = {
  Query: {
    voiceCatalog: async (_, { siteId }, ctx) => {
      authorize(await ctx.actor(), siteId, "content.read");
      const [voices, usage] = await Promise.all([ctx.voices.voices(), ctx.voices.usage()]);
      return {
        provider: ctx.voices.provider,
        voices: voices.map((v) => ({
          ...v,
          gender: v.gender === "female" ? "FEMALE" : "MALE",
          accent: v.accent === "us" ? "US" : "UK",
        })),
        charactersUsed: usage?.charactersUsed ?? null,
        charactersLimit: usage?.charactersLimit ?? null,
      };
    },
  },
  Mutation: {
    requestVoiceovers: async (_, { localizationId, voiceIds }, ctx) => {
      const siteId = await siteOfLocalization(ctx.db, localizationId);
      if (!siteId) throw notFound("Lesson");
      const actor = authorize(await ctx.actor(), siteId, "content.write");
      return audio.requestVoiceovers(ctx.db, ctx.voices, actor.user.id, localizationId, voiceIds);
    },
    requestConversationVoiceover: async (_, { input }, ctx) => {
      const siteId = await siteOfLocalization(ctx.db, input.localizationId);
      if (!siteId) throw notFound("Lesson");
      const actor = authorize(await ctx.actor(), siteId, "content.write");
      return audio.requestConversation(ctx.db, ctx.voices, actor.user.id, input);
    },
    approveAudioTrack: async (_, { id }, ctx) => audio.approveTrack(ctx.db, await onTrack(ctx, id), id),
    deleteAudioTrack: async (_, { id }, ctx) => audio.deleteTrack(ctx.db, await onTrack(ctx, id), id),

    reportWorkerRest: (_, { until }, ctx) => {
      worker(ctx);
      ctx.workerRest.set(until ?? null);
      return true;
    },
    claimJob: async (_, { types }, ctx) => {
      worker(ctx);
      // A bound on the list, comfortably above the worker's job types (13 with the writing bank, ADR 0027).
      return claimJob(ctx.db, types.slice(0, MAX_CLAIM_TYPES));
    },
    createJobUpload: async (_, { jobId, claimToken, contentType }, ctx) => {
      worker(ctx);
      return audio.createJobUpload(ctx.db, ctx.storage, jobId, claimToken, contentType);
    },
    completeJob: async (_, { jobId, claimToken, result }, ctx) => {
      worker(ctx);
      const type = await jobTypeOf(ctx.db, jobId);
      if (type === QUESTIONS_JOB) {
        return ctx.db.transaction(async (tx) => completeQuestionJob(tx, await heldJob(tx, jobId, claimToken), result));
      }
      const step = type ? PREPARATION_STEPS[type] : undefined;
      if (step) {
        // Then the next step of the automatic translation and grammar, after a pause (ADR 0032, 0033).
        return ctx.db.transaction(async (tx) => {
          const job = await heldJob(tx, jobId, claimToken);
          const done = await step.complete(tx, job, result);
          const payload = job.payloadJson as { revisionId: string; locale?: string };
          await prepareNext(tx, { ...payload, createdBy: job.createdBy }, step.name);
          return done;
        });
      }
      if (type === dictionary.WORDS_JOB) {
        // New words are voiced in the site's voices: a site gets its first ones here (outside the transaction).
        const held = await heldJob(ctx.db, jobId, claimToken);
        await dictionary.ensureVoices(ctx.db, held.siteId, ctx.voices);
        const done = await ctx.db.transaction(async (tx) =>
          dictionary.completeWordsJob(tx, await heldJob(tx, jobId, claimToken), result)
        );
        // The lesson page was refreshed at publishing, before its words were known: refresh it again.
        const lesson = await dictionary.lessonOfRevision(
          ctx.db,
          (held.payloadJson as { revisionId: string }).revisionId
        );
        if (lesson) void ctx.revalidator.notify(tagsForResource(lesson.kind, lesson.slug));
        return done;
      }
      if (type === dictionary.TRANSLATE_WORDS_JOB) {
        return ctx.db.transaction(async (tx) =>
          dictionary.completeTranslateWordsJob(tx, await heldJob(tx, jobId, claimToken), result)
        );
      }
      if (type === DETAILS_JOB) {
        return ctx.db.transaction(async (tx) => completeDetailsJob(tx, await heldJob(tx, jobId, claimToken), result));
      }
      if (type === dictionary.VOICE_WORDS_JOB) {
        return ctx.db.transaction(async (tx) =>
          dictionary.completeVoiceJob(tx, await heldJob(tx, jobId, claimToken), result)
        );
      }
      if (type === WRITE_JOB) {
        return ctx.db.transaction(async (tx) => completeWriteJob(tx, await heldJob(tx, jobId, claimToken), result));
      }
      const bankJob = {
        [bank.QUESTIONS_JOB]: bank.completeQuestionsJob,
        [bank.HINTS_JOB]: bank.completeHintsJob,
        [bank.SAMPLES_JOB]: bank.completeSamplesJob,
        [speaking.QUESTIONS_JOB]: speaking.completeQuestionsJob,
        [speaking.SAMPLES_JOB]: speaking.completeSamplesJob,
        [speaking.VOICE_JOB]: speaking.completeVoiceJob,
        [speaking.TRANSLATE_JOB]: speaking.completeTranslateJob,
        [sentences.SENTENCES_JOB]: sentences.completeJob,
      }[type ?? ""];
      if (bankJob) {
        return ctx.db.transaction(async (tx) => bankJob(tx, await heldJob(tx, jobId, claimToken), result));
      }
      if (type === LEXICON_JOB) {
        return ctx.db.transaction(async (tx) => completeLexiconJob(tx, await heldJob(tx, jobId, claimToken), result));
      }
      if (type === VOCAB_JOB) {
        return ctx.db.transaction(async (tx) => completeSuggestJob(tx, await heldJob(tx, jobId, claimToken), result));
      }
      return audio.completeJob(ctx.db, jobId, claimToken, result);
    },
    renewJobLease: async (_, { jobId, claimToken, done, total }, ctx) => {
      worker(ctx);
      return renewLease(ctx.db, jobId, claimToken, done != null && total != null ? { done, total } : null);
    },
    failJob: async (_, { jobId, claimToken, error, retryable }, ctx) => {
      worker(ctx);
      return audio.failJob(ctx.db, jobId, claimToken, error, retryable);
    },
  },
  ClaimedJob: {
    payload: (j) => j.payloadJson,
    claimToken: (j) => j.claimToken ?? "",
    attempt: (j) => j.attempts,
  },
  AudioTrack: {
    gender: (t) => (t.gender === "female" ? "FEMALE" : "MALE"),
    accent: (t) => (t.accent === "us" ? "US" : "UK"),
    mode: (t) => (t.mode === "conversation" ? "CONVERSATION" : "SINGLE"),
    speakers: (t) =>
      Array.isArray(t.speakers) ? (t.speakers as { host: number; voiceId: string; voiceName: string }[]) : [],
    label: async (t, _, ctx) => {
      if (t.mode !== "conversation") return trackLabel(t.gender, t.accent);
      const revision = await ctx.loaders.revision.load(t.revisionId);
      const names = (revision?.speakerNames ?? {}) as { host1?: string | null; host2?: string | null };
      return `Conversation · ${names.host1 || "Host 1"} & ${names.host2 || "Host 2"}`;
    },
    url: async (t, _, ctx) => {
      if (!t.assetId) return null;
      const [asset, revision] = await Promise.all([
        ctx.loaders.mediaAsset.load(t.assetId),
        ctx.loaders.revision.load(t.revisionId),
      ]);
      if (!asset) return null;
      // Published audio gets a lasting link (pages that show it are cached); drafts keep private, short-lived ones.
      const ext = asset.objectKey.split(".").pop() ?? "mp3";
      return revision?.status === "PUBLISHED"
        ? ctx.storage.publishedUrl(t.id, ext)
        : ctx.storage.downloadUrl(asset.objectKey, URL_TTL_SECONDS);
    },
    wordTimings: (t) =>
      (Array.isArray(t.wordTimings) ? (t.wordTimings as AudioTrackModel["wordTimings"] & unknown[]) : []) as never,
    stale: async (t, _, ctx) => {
      const revision = await ctx.loaders.revision.load(t.revisionId);
      if (!revision || revision.status === "PUBLISHED" || revision.status === "SUPERSEDED") return false;
      return audio.ttsTextOf(revision.richText as RichTextDocument).hash !== t.textHash;
    },
  },
};
