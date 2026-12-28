import type { GraphQLResolveInfo, GraphQLScalarType, GraphQLScalarTypeConfig } from 'graphql';
import type { SiteModel, TopicModel, ExamLabelModel, PublishedResourceModel, EditorialResourceModel, EditorialLocalizationModel, RevisionModel, ExerciseSetModel, QuestionModel, QuestionOptionModel, LexicalEntryModel, LexicalSenseModel, EditorialSenseModel, SenseRevisionModel, VocabularyItemModel, AudioTrackModel, ClaimedJobModel, ViewerModel, MembershipModel } from '../models';
import type { GraphQLContext } from '../context';
export type Maybe<T> = T | null;
export type InputMaybe<T> = Maybe<T>;
export type Omit<T, K extends keyof T> = Pick<T, Exclude<keyof T, K>>;
export type RequireFields<T, K extends keyof T> = Omit<T, K> & { [P in K]-?: NonNullable<T[P]> };
/** All built-in and custom scalars, mapped to their actual values */
export type Scalars = {
  ID: { input: string; output: string; }
  String: { input: string; output: string; }
  Boolean: { input: boolean; output: boolean; }
  Int: { input: number; output: number; }
  Float: { input: number; output: number; }
  /** An ISO 8601 date-time, in UTC. */
  DateTime: { input: Date; output: Date; }
  /**
   * Exercises as editors write them: a list of sets, each {title, instructions?, questions: [...]}, where a question is
   * {type, points?, prompt, options? (single choice), grading, explanation?}. Validated in full by the API; see
   * apps/api/src/modules/assessment/schemas.ts for the exact shape of each question type. Editorial only.
   */
  ExercisePayload: { input: unknown; output: unknown; }
  /** Job data, validated per job type by the API. */
  JobPayload: { input: unknown; output: unknown; }
  /**
   * A rich-text document (Tiptap JSON, schema version 1). Validated by the API on every write; only known node
   * and mark types are accepted, and links must be http(s) or mailto.
   */
  RichText: { input: unknown; output: unknown; }
};

export type AnalysisApproval = {
  clauses: Array<SentenceClauseInput>;
  id: Scalars['ID']['input'];
  /** The parts and clauses to keep: the drafted ones, or the editor's corrections. */
  parts: Array<SentencePartInput>;
};

/** One sentence of a draft's script (code-point offsets into its block), with its analysis if it has one. */
export type AnalysisSentence = {
  __typename?: 'AnalysisSentence';
  analysis?: Maybe<SentenceAnalysis>;
  blockId: Scalars['String']['output'];
  end: Scalars['Int']['output'];
  source: Scalars['String']['output'];
  start: Scalars['Int']['output'];
};

export type AnalysisStatus =
  /** Checked by an editor: learners see it once the lesson is published. */
  | 'APPROVED'
  /** Drafted from the grammar, waiting for an editor. */
  | 'DRAFT';

/** Whether an answer answers its question. */
export type AnswerVerdict =
  /** Off topic. */
  | 'NO'
  /** On topic, but misses part of what was asked. */
  | 'PARTLY'
  /** Fully, and on topic. */
  | 'YES';

export type ArticleResource = Resource & {
  __typename?: 'ArticleResource';
  body: Scalars['RichText']['output'];
  cefrLevel?: Maybe<CefrLevel>;
  examLabels: Array<ExamLabel>;
  exerciseSets: Array<ExerciseSet>;
  id: Scalars['ID']['output'];
  kind: ResourceKind;
  locale: Scalars['String']['output'];
  publishedAt: Scalars['DateTime']['output'];
  revisionNo: Scalars['Int']['output'];
  slug: Scalars['String']['output'];
  summary?: Maybe<Scalars['String']['output']>;
  title: Scalars['String']['output'];
  topics: Array<Topic>;
};

/** A voice reading a revision's text: one voice, or two hosts in a conversation. */
export type AudioTrack = {
  __typename?: 'AudioTrack';
  accent: VoiceAccent;
  characters: Scalars['Int']['output'];
  createdAt: Scalars['DateTime']['output'];
  durationMs?: Maybe<Scalars['Int']['output']>;
  error?: Maybe<Scalars['String']['output']>;
  gender: VoiceGender;
  id: Scalars['ID']['output'];
  /** For learners: "Woman · UK", or "Conversation · Kate & Max". */
  label: Scalars['String']['output'];
  mode: VoiceoverMode;
  modelId?: Maybe<Scalars['String']['output']>;
  /** Both hosts' voices, for conversations; empty for a single voice. */
  speakers: Array<TrackSpeaker>;
  /** Editorial: the text changed after this voice-over was made. */
  stale: Scalars['Boolean']['output'];
  status: AudioTrackStatus;
  /** A time-limited address for the audio file, once it exists. */
  url?: Maybe<Scalars['String']['output']>;
  voiceName: Scalars['String']['output'];
  /** Empty when the provider gave no timings: they're never invented. */
  wordTimings: Array<WordTiming>;
};

export type AudioTrackStatus =
  | 'APPROVED'
  | 'FAILED'
  | 'GENERATING'
  | 'READY';

export type AutoLessonInput = {
  /** Academic exam-style: formal register, paragraphs fit for matching questions. No exam names. */
  examStyle: Scalars['Boolean']['input'];
  /** A2, B1, B2 or C1. */
  level: CefrLevel;
  siteId: Scalars['ID']['input'];
  /** Optional: what the lesson is about. Without one, the model chooses. */
  topic?: InputMaybe<Scalars['String']['input']>;
  /** About 400, 600 or 800 words. */
  words: Scalars['Int']['input'];
};

/** A learner's sentence built from a prompt. */
export type BuiltSentenceCheck = {
  __typename?: 'BuiltSentenceCheck';
  correction: WritingCorrection;
  /** No mistakes and every prompt word used. */
  isCorrect: Scalars['Boolean']['output'];
  /** The prompt's word groups the sentence leaves out. */
  missing: Array<Scalars['String']['output']>;
};

/** A learner's ideas turned into one finished spoken answer at the question's level. */
export type BuiltSpeakingAnswer = {
  __typename?: 'BuiltSpeakingAnswer';
  answer: Scalars['String']['output'];
  /** What it corrected in the learner's words (up to six). */
  fixes: Array<SpeakingAnswerFix>;
  /** One tip for answering this kind of question better. */
  tip: Scalars['String']['output'];
};

/** CEFR levels. An editorial estimate of a lesson's difficulty, not a guarantee of a learner's level. */
export type CefrLevel =
  | 'A1'
  | 'A2'
  | 'B1'
  | 'B2'
  | 'C1'
  | 'C2';

/** The real errors in a learner's message (grammar, wrong words, spelling); casual chat style is left alone. */
export type ChatCorrection = {
  __typename?: 'ChatCorrection';
  /** The message with only these errors fixed. */
  corrected: Scalars['String']['output'];
  issues: Array<WritingIssue>;
  /** The message as checked (spaces tidied); issue positions point into it. */
  original: Scalars['String']['output'];
};

/** A message earlier in the chat (the browser keeps the chat; the API keeps nothing). */
export type ChatMessageInput = {
  role: ChatRole;
  text: Scalars['String']['input'];
};

export type ChatRole =
  | 'FRIEND'
  | 'LEARNER';

/** What the learner and the AI friend chat about. */
export type ChatTopic =
  | 'ANYTHING'
  | 'DAILY_LIFE'
  | 'FILMS_MUSIC'
  | 'FOOD'
  | 'HOBBIES'
  | 'TRAVEL'
  | 'WORK_STUDY';

export type ChatTurn = {
  __typename?: 'ChatTurn';
  /** Null when the message has no real errors (or there was no message). */
  correction?: Maybe<ChatCorrection>;
  /** The friend's next message: a reply to what the learner meant. */
  reply: Scalars['String']['output'];
};

export type ChoiceAnswer = {
  __typename?: 'ChoiceAnswer';
  optionId: Scalars['ID']['output'];
};

export type ChoicesAnswer = {
  __typename?: 'ChoicesAnswer';
  optionIds: Array<Scalars['ID']['output']>;
};

/** An Analysis Mode chunk of a sentence (code points from its start) and the piece of the translation that means it. */
export type ChunkLink = {
  __typename?: 'ChunkLink';
  end: Scalars['Int']['output'];
  /** The chunk's part (learners' links): both pieces light up in its Analysis Mode colour. */
  role?: Maybe<SentenceRole>;
  start: Scalars['Int']['output'];
  targetEnd: Scalars['Int']['output'];
  targetStart: Scalars['Int']['output'];
};

/** A chunk of a sentence (code points from the sentence's start, and its part) with its translation, if it has one. */
export type ChunkPiece = {
  __typename?: 'ChunkPiece';
  end: Scalars['Int']['output'];
  role: SentenceRole;
  /** The English chunk. */
  source: Scalars['String']['output'];
  start: Scalars['Int']['output'];
  text?: Maybe<Scalars['String']['output']>;
};

/** An analysed sentence of a draft, its chunks, and their translations (id and status once drafted). */
export type ChunkSentence = {
  __typename?: 'ChunkSentence';
  /** Approved automatically as it came from the local language model (ADR 0032), not by an editor. */
  autoApproved: Scalars['Boolean']['output'];
  blockId: Scalars['String']['output'];
  chunks: Array<ChunkPiece>;
  end: Scalars['Int']['output'];
  source: Scalars['String']['output'];
  start: Scalars['Int']['output'];
  status?: Maybe<TranslationStatus>;
  translationId?: Maybe<Scalars['ID']['output']>;
};

export type ChunkTranslationApproval = {
  id: Scalars['ID']['input'];
  /** One translation per chunk, in order: the drafted ones, or the editor's edits. */
  texts: Array<Scalars['String']['input']>;
};

export type ClaimedJob = {
  __typename?: 'ClaimedJob';
  attempt: Scalars['Int']['output'];
  claimToken: Scalars['String']['output'];
  id: Scalars['ID']['output'];
  payload: Scalars['JobPayload']['output'];
  type: Scalars['String']['output'];
};

export type ClauseKind =
  /** Works as an Adverbial (because, when, although…). */
  | 'ADVERBIAL'
  /** Works as a noun: a Subject or an Object (that…, what…, how…). */
  | 'NOUN'
  /** Describes a noun (who, which, that…). */
  | 'RELATIVE';

/** Complete the sentences, summary or notes: one mark per gap, answers within the word limit. */
export type CompletionQuestion = Question & {
  __typename?: 'CompletionQuestion';
  id: Scalars['ID']['output'];
  points: Scalars['Int']['output'];
  position: Scalars['Int']['output'];
  segments: Array<GapFillSegment>;
  type: QuestionType;
  variant: CompletionVariant;
  /** When set, answers are chosen from these words. */
  wordBox?: Maybe<Array<Scalars['String']['output']>>;
  /** NO MORE THAN this many WORDS. */
  wordLimit: Scalars['Int']['output'];
};

export type CompletionVariant =
  | 'NOTE'
  | 'SENTENCE'
  | 'SUMMARY';

export type ConversationHostInput = {
  /** Shown to learners instead of HOST1/HOST2 (saved on the draft). */
  name?: InputMaybe<Scalars['String']['input']>;
  voiceId: Scalars['ID']['input'];
};

export type ConversationVoiceoverInput = {
  host1: ConversationHostInput;
  host2: ConversationHostInput;
  localizationId: Scalars['ID']['input'];
  /** eleven_v3 (the default) or eleven_v3_conversational. */
  modelId: Scalars['String']['input'];
};

export type CorrectAnswer = ChoiceAnswer | ChoicesAnswer | GapsAnswer | JudgementAnswer | MatchesAnswer | TextAnswer;

export type CreateResourceInput = {
  body?: InputMaybe<Scalars['RichText']['input']>;
  cefrLevel?: InputMaybe<CefrLevel>;
  kind: ResourceKind;
  locale?: Scalars['String']['input'];
  siteId: Scalars['ID']['input'];
  slug: Scalars['String']['input'];
  speakerNames?: InputMaybe<SpeakerNamesInput>;
  summary?: InputMaybe<Scalars['String']['input']>;
  title: Scalars['String']['input'];
  topicSlugs?: InputMaybe<Array<Scalars['String']['input']>>;
  /** A reading's translation languages (vi, fr, de; ADR 0034). Vietnamese when left out. */
  translationLocales?: InputMaybe<Array<Scalars['String']['input']>>;
};

/** A Quick dictionary card's entry. */
export type DictionaryCard = {
  __typename?: 'DictionaryCard';
  /** Lasting links to the word said in the site's UK and US voices, once voiced. */
  audioUk?: Maybe<Scalars['String']['output']>;
  audioUs?: Maybe<Scalars['String']['output']>;
  definition?: Maybe<Scalars['String']['output']>;
  id: Scalars['ID']['output'];
  ipaUk?: Maybe<Scalars['String']['output']>;
  ipaUs?: Maybe<Scalars['String']['output']>;
  /** noun, verb, adj or adv. */
  pos: Scalars['String']['output'];
  translations: Array<DictionaryTranslation>;
  /** The base form ("disrupt"). */
  word: Scalars['String']['output'];
};

/** Words with details, words the local AI couldn't do, of all the words that get them (everyday nouns, verbs, adjectives, adverbs). Made 10 words a chunk with a rest after each; an admin approves chunks (ADR 0045). */
export type DictionaryDetailsProgress = {
  __typename?: 'DictionaryDetailsProgress';
  /** Approved chunks not started yet. */
  chunksLeft: Scalars['Int']['output'];
  commonDone: Scalars['Int']['output'];
  /** The word bank's words (ADR 0045): all, and those with details. */
  commonTotal: Scalars['Int']['output'];
  done: Scalars['Int']['output'];
  failed: Scalars['Int']['output'];
  /** When the next chunk starts, while the computer rests after one. */
  restingUntil?: Maybe<Scalars['DateTime']['output']>;
  total: Scalars['Int']['output'];
  /** No approved chunk is left but words are: an admin's approval carries on. */
  waitingForApproval: Scalars['Boolean']['output'];
  /** A chunk is waiting or being made. */
  working: Scalars['Boolean']['output'];
};

/** For admins: an entry, with what's behind its card. */
export type DictionaryEntry = {
  __typename?: 'DictionaryEntry';
  /** Why voicing failed, if it did. */
  audioError?: Maybe<Scalars['String']['output']>;
  audioUk?: Maybe<Scalars['String']['output']>;
  audioUs?: Maybe<Scalars['String']['output']>;
  /** Its place in the word bank's lists (NGSL 1–2809, NAWL from 3001), if it's in them. */
  commonRank?: Maybe<Scalars['Int']['output']>;
  definition?: Maybe<Scalars['String']['output']>;
  details?: Maybe<WordDetails>;
  /** Why the local AI couldn't make the details, if it couldn't. */
  detailsError?: Maybe<Scalars['String']['output']>;
  id: Scalars['ID']['output'];
  ipaUk?: Maybe<Scalars['String']['output']>;
  ipaUs?: Maybe<Scalars['String']['output']>;
  pos: Scalars['String']['output'];
  translations: Array<DictionaryTranslation>;
  word: Scalars['String']['output'];
};

export type DictionaryEntryInput = {
  definition?: InputMaybe<Scalars['String']['input']>;
  ipaUk?: InputMaybe<Scalars['String']['input']>;
  ipaUs?: InputMaybe<Scalars['String']['input']>;
  /** Saved as the editor's own translation (no longer a machine one); empty removes it. */
  vietnamese?: InputMaybe<Scalars['String']['input']>;
};

/** A lesson a dictionary word appears in. */
export type DictionaryLesson = {
  __typename?: 'DictionaryLesson';
  slug: Scalars['String']['output'];
  title: Scalars['String']['output'];
};

/** For admins: the Quick dictionary's size, what's waiting, the voices and the ElevenLabs credit check. */
export type DictionaryOverview = {
  __typename?: 'DictionaryOverview';
  charactersLimit?: Maybe<Scalars['Int']['output']>;
  charactersUsed?: Maybe<Scalars['Int']['output']>;
  /** How far the words' details (meanings, word family, synonyms with examples; ADR 0044) have got. */
  details: DictionaryDetailsProgress;
  entries: Scalars['Int']['output'];
  failedVoices: Scalars['Int']['output'];
  /** Published lessons whose words aren't in the dictionary yet (published before it existed). */
  lessonsWithoutWords: Scalars['Int']['output'];
  machineTranslations: Scalars['Int']['output'];
  /** Voicing stopped at 95% of the month's characters. */
  paused: Scalars['Boolean']['output'];
  usageCheckedAt?: Maybe<Scalars['DateTime']['output']>;
  voiceUk?: Maybe<Scalars['String']['output']>;
  voiceUs?: Maybe<Scalars['String']['output']>;
  waitingVoices: Scalars['Int']['output'];
  /** 80% of the month's characters used, or paused: show a warning. */
  warning: Scalars['Boolean']['output'];
  withoutVietnamese: Scalars['Int']['output'];
  /** Words from the word bank (ADR 0045); 0 until it's added. */
  wordBank: Scalars['Int']['output'];
};

export type DictionaryTranslation = {
  __typename?: 'DictionaryTranslation';
  language: Scalars['String']['output'];
  /** WIKTIONARY, AI (shown as a machine translation) or EDITOR. */
  source: Scalars['String']['output'];
  text: Scalars['String']['output'];
};

/** A word of the Dictionary page (ADR 0016): from Wiktionary, with the site's sounds and lessons when it has them. */
export type DictionaryWord = {
  __typename?: 'DictionaryWord';
  /** Lasting links to the word said in the site's UK and US voices (words from its lessons, once voiced). */
  audioUk?: Maybe<Scalars['String']['output']>;
  audioUs?: Maybe<Scalars['String']['output']>;
  definition?: Maybe<Scalars['String']['output']>;
  /** Meanings, word family and synonyms with examples (ADR 0044): words from the site's lessons, once the local AI has made them. */
  details?: Maybe<WordDetails>;
  ipaUk?: Maybe<Scalars['String']['output']>;
  ipaUs?: Maybe<Scalars['String']['output']>;
  /** Published lessons that use the word (up to 3). */
  lessons: Array<DictionaryLesson>;
  /** noun, verb, adj, adv… */
  pos: Scalars['String']['output'];
  translations: Array<DictionaryTranslation>;
  word: Scalars['String']['output'];
};

export type DraftAnalysis = {
  __typename?: 'DraftAnalysis';
  sentences: Array<AnalysisSentence>;
  /** The latest analysis job: same states as vocabulary suggestions. */
  state: VocabularySuggestionsState;
};

export type DraftChunkTranslations = {
  __typename?: 'DraftChunkTranslations';
  /** vi for now. */
  locale: Scalars['String']['output'];
  sentences: Array<ChunkSentence>;
  /** The latest chunk translation job: same states as vocabulary suggestions. */
  state: VocabularySuggestionsState;
  /** How many sentences have no approved analysis yet (their chunks come from Analysis Mode). */
  unanalysed: Scalars['Int']['output'];
  /** False when the language model wasn't reachable. */
  usedLanguageModel?: Maybe<Scalars['Boolean']['output']>;
};

export type DraftTranslations = {
  __typename?: 'DraftTranslations';
  /** True while this language's chunk links are being drafted. */
  linking: Scalars['Boolean']['output'];
  /** vi, fr or de. */
  locale: Scalars['String']['output'];
  sentences: Array<TranslationSentence>;
  /** The latest translation job for this language: same states as vocabulary suggestions. */
  state: VocabularySuggestionsState;
  /** How many translations of analysed sentences have no chunk links yet. */
  unlinked: Scalars['Int']['output'];
  /** False when the language model wasn't reachable (nothing can be translated without it). */
  usedLanguageModel?: Maybe<Scalars['Boolean']['output']>;
};

export type EditorialLocalization = {
  __typename?: 'EditorialLocalization';
  draft?: Maybe<Revision>;
  id: Scalars['ID']['output'];
  locale: Scalars['String']['output'];
  published?: Maybe<Revision>;
  slug: Scalars['String']['output'];
};

export type EditorialResource = {
  __typename?: 'EditorialResource';
  archivedAt?: Maybe<Scalars['DateTime']['output']>;
  createdAt: Scalars['DateTime']['output'];
  id: Scalars['ID']['output'];
  kind: ResourceKind;
  localizations: Array<EditorialLocalization>;
  site: Site;
};

export type EditorialSense = {
  __typename?: 'EditorialSense';
  draft?: Maybe<SenseRevision>;
  entry: LexicalEntry;
  id: Scalars['ID']['output'];
  partOfSpeech: Scalars['String']['output'];
  published?: Maybe<SenseRevision>;
  senseKey: Scalars['String']['output'];
  site: Site;
};

export type ExamLabel = {
  __typename?: 'ExamLabel';
  code: Scalars['String']['output'];
  id: Scalars['ID']['output'];
  name: Scalars['String']['output'];
};

export type ExerciseSet = {
  __typename?: 'ExerciseSet';
  id: Scalars['ID']['output'];
  instructions?: Maybe<Scalars['String']['output']>;
  questions: Array<Question>;
  title: Scalars['String']['output'];
};

export type GapAnswer = {
  __typename?: 'GapAnswer';
  gapId: Scalars['String']['output'];
  /** The first accepted answer. */
  text: Scalars['String']['output'];
};

export type GapAnswerInput = {
  gapId: Scalars['String']['input'];
  text: Scalars['String']['input'];
};

export type GapFillQuestion = Question & {
  __typename?: 'GapFillQuestion';
  id: Scalars['ID']['output'];
  points: Scalars['Int']['output'];
  position: Scalars['Int']['output'];
  segments: Array<GapFillSegment>;
  type: QuestionType;
};

export type GapFillSegment = GapSegment | TextSegment;

export type GapSegment = {
  __typename?: 'GapSegment';
  gapId: Scalars['String']['output'];
};

export type GapsAnswer = {
  __typename?: 'GapsAnswer';
  gaps: Array<GapAnswer>;
};

export type GradePracticeInput = {
  /** At most 100. */
  answers: Array<PracticeAnswerInput>;
  exerciseSetId: Scalars['ID']['input'];
};

/** The API's own view of its health. Public: it reveals no hostnames, versions of dependencies or errors. */
export type Health = {
  __typename?: 'Health';
  database: HealthStatus;
  status: HealthStatus;
};

/** Whether a part of the system is working. */
export type HealthStatus =
  | 'DOWN'
  | 'OK';

export type Judgement =
  | 'FALSE'
  | 'NO'
  | 'NOT_GIVEN'
  | 'TRUE'
  | 'YES';

export type JudgementAnswer = {
  __typename?: 'JudgementAnswer';
  judgement: Judgement;
};

/** Which parts of a lesson are finished. Review and publishing wait until none is missing. */
export type LessonChecklist = {
  __typename?: 'LessonChecklist';
  /** Required parts that aren't finished yet. */
  missing: Array<LessonPart>;
  /** At least one question. */
  questions: Scalars['Boolean']['output'];
  /** The text isn't empty. */
  script: Scalars['Boolean']['output'];
  /** At least one word or phrase linked. */
  vocabulary: Scalars['Boolean']['output'];
  /** An approved voice-over that still matches the text. */
  voiceover: Scalars['Boolean']['output'];
};

export type LessonDownload = {
  __typename?: 'LessonDownload';
  file: LessonDownloadFile;
  format: LessonDownloadFormat;
  /** Where to download it (the API's public address). */
  url: Scalars['String']['output'];
};

export type LessonDownloadFile =
  /** The passage in Analysis Mode: sentence parts coloured and lettered, clauses in brackets (ADR 0019). */
  | 'ANALYSIS'
  /** The answers with the editor's explanations. */
  | 'ANSWER_KEY'
  /**
   * The passage as the learner reads it, with the reading page's switches: add ?translation=vi (fr, de) for each
   * sentence's translation under it (&layout=paragraph: each paragraph's under it), &analysis=1 for Analysis Mode,
   * &color=1f4e8c for the translations' colour.
   */
  | 'ARTICLE'
  /** The passage and its questions, laid out like an IELTS paper (no answers). */
  | 'READING_TEST'
  /** The vocabulary sheet, in the learner's language: add ?language=vi (fr, de) to the link. */
  | 'VOCABULARY';

export type LessonDownloadFormat =
  | 'DOCX'
  | 'PDF';

/** The four parts of a reading lesson. */
export type LessonPart =
  | 'QUESTIONS'
  | 'SCRIPT'
  | 'VOCABULARY'
  | 'VOICEOVER';

/** A word of a published lesson that has a card: where it is (code points into its block) and its entry. */
export type LessonWord = {
  __typename?: 'LessonWord';
  blockId: Scalars['String']['output'];
  end: Scalars['Int']['output'];
  entryId: Scalars['ID']['output'];
  /** How the written form relates to the entry ("past tense of"), or null for the base form. */
  form?: Maybe<Scalars['String']['output']>;
  /** For a phrase's part, where the phrase's first part starts: a split phrase's parts ("took … away") share it. Null for a single word. */
  phraseStart?: Maybe<Scalars['Int']['output']>;
  start: Scalars['Int']['output'];
};

export type LexicalCollectionResource = Resource & {
  __typename?: 'LexicalCollectionResource';
  body: Scalars['RichText']['output'];
  cefrLevel?: Maybe<CefrLevel>;
  examLabels: Array<ExamLabel>;
  exerciseSets: Array<ExerciseSet>;
  id: Scalars['ID']['output'];
  /** The words, pinned to the exact sense revisions chosen when the collection was published. */
  items: Array<LexicalSense>;
  kind: ResourceKind;
  locale: Scalars['String']['output'];
  publishedAt: Scalars['DateTime']['output'];
  revisionNo: Scalars['Int']['output'];
  slug: Scalars['String']['output'];
  summary?: Maybe<Scalars['String']['output']>;
  title: Scalars['String']['output'];
  topics: Array<Topic>;
};

export type LexicalEntry = {
  __typename?: 'LexicalEntry';
  displayForm: Scalars['String']['output'];
  id: Scalars['ID']['output'];
  kind: LexicalEntryKind;
  language: Scalars['String']['output'];
  /** Published senses only. */
  senses: Array<LexicalSense>;
};

export type LexicalEntryKind =
  | 'COLLOCATION'
  | 'IDIOM'
  | 'PHRASAL_VERB'
  | 'PHRASE'
  /** A grammar or sentence pattern, e.g. "If I were you, I'd + verb". Learners add it whole. */
  | 'SENTENCE_PATTERN'
  | 'WORD';

export type LexicalExample = {
  __typename?: 'LexicalExample';
  explanation?: Maybe<Scalars['String']['output']>;
  sentence: Scalars['String']['output'];
};

export type LexicalExampleInput = {
  explanation?: InputMaybe<Scalars['String']['input']>;
  sentence: Scalars['String']['input'];
};

export type LexicalItem = LexicalItemContent & {
  __typename?: 'LexicalItem';
  definition?: Maybe<Scalars['String']['output']>;
  examples: Array<LexicalItemExample>;
  id: Scalars['ID']['output'];
  kind: LexicalItemKind;
  languages: Array<LexicalItemLanguage>;
  pairedWith?: Maybe<Scalars['String']['output']>;
  partOfSpeech?: Maybe<Scalars['String']['output']>;
  pronunciation?: Maybe<Scalars['String']['output']>;
  question?: Maybe<Scalars['String']['output']>;
  source: LexicalItemSource;
  status: LexicalItemStatus;
  synonyms: Array<LexicalItemSynonym>;
  text: Scalars['String']['output'];
  usage?: Maybe<Scalars['String']['output']>;
};

export type LexicalItemApproval = {
  id: Scalars['ID']['input'];
  kind: LexicalItemKind;
};

export type LexicalItemContent = {
  /** The English definition (for a structure: when to use it). */
  definition?: Maybe<Scalars['String']['output']>;
  examples: Array<LexicalItemExample>;
  id: Scalars['ID']['output'];
  kind: LexicalItemKind;
  languages: Array<LexicalItemLanguage>;
  /** A paraphrase's other side: the question's words. */
  pairedWith?: Maybe<Scalars['String']['output']>;
  partOfSpeech?: Maybe<Scalars['String']['output']>;
  pronunciation?: Maybe<Scalars['String']['output']>;
  /** The question it belongs to, as the sheet labels it ("Q2"). */
  question?: Maybe<Scalars['String']['output']>;
  synonyms: Array<LexicalItemSynonym>;
  text: Scalars['String']['output'];
  usage?: Maybe<Scalars['String']['output']>;
};

export type LexicalItemExample = {
  __typename?: 'LexicalItemExample';
  /** True when the sentence is in the lesson's script. */
  inText: Scalars['Boolean']['output'];
  text: Scalars['String']['output'];
  translations: Array<LexicalItemTranslation>;
};

export type LexicalItemKind =
  | 'COLLOCATION'
  | 'IDIOM'
  | 'KEYWORD'
  /** A paraphrase: other words for the same idea, as IELTS questions reword the passage. */
  | 'PARAPHRASE'
  | 'PHRASAL_VERB'
  /** A sentence structure or grammar pattern. */
  | 'STRUCTURE';

/** What one native language's sheet adds to an item. */
export type LexicalItemLanguage = {
  __typename?: 'LexicalItemLanguage';
  /** The definition in this language. */
  definition?: Maybe<Scalars['String']['output']>;
  language: Scalars['String']['output'];
  meaning?: Maybe<Scalars['String']['output']>;
  notes: Array<LexicalItemNote>;
};

export type LexicalItemNote = {
  __typename?: 'LexicalItemNote';
  text: Scalars['String']['output'];
  translation?: Maybe<Scalars['String']['output']>;
};

/** Where an item came from (ADR 0031). */
export type LexicalItemSource =
  /** Suggested by the local AI from the script; an owner or admin approves it like a sheet's item. */
  | 'AI'
  /** The editor's vocabulary sheet. */
  | 'SHEET';

export type LexicalItemStatus =
  /** Checked by an editor: learners see it once the lesson is published. */
  | 'APPROVED'
  /** Read from the sheet, waiting for an editor. */
  | 'DRAFT';

export type LexicalItemSynonym = {
  __typename?: 'LexicalItemSynonym';
  /** When to use it: register, nuance. */
  note?: Maybe<Scalars['String']['output']>;
  text: Scalars['String']['output'];
  translations: Array<LexicalItemTranslation>;
};

/** A text in one native language. */
export type LexicalItemTranslation = {
  __typename?: 'LexicalItemTranslation';
  language: Scalars['String']['output'];
  text: Scalars['String']['output'];
};

/** One meaning of a headword, as one exact revision. */
export type LexicalSense = {
  __typename?: 'LexicalSense';
  cefrLevel?: Maybe<CefrLevel>;
  definition: Scalars['String']['output'];
  entry: LexicalEntry;
  examples: Array<LexicalExample>;
  id: Scalars['ID']['output'];
  partOfSpeech: Scalars['String']['output'];
  pronunciations: Array<Pronunciation>;
  register?: Maybe<Scalars['String']['output']>;
  revisionId: Scalars['ID']['output'];
  senseKey: Scalars['String']['output'];
  translations: Array<Translation>;
  usageNote?: Maybe<Scalars['String']['output']>;
};

export type LexicalSheetRead = {
  __typename?: 'LexicalSheetRead';
  /** New items. */
  added: Scalars['Int']['output'];
  /** Items already in the lesson: updated from the sheet, to be checked again. */
  updated: Scalars['Int']['output'];
};

/** The local AI looking for more lexical items in the script (ADR 0031). */
export type LexicalSuggestions = {
  __typename?: 'LexicalSuggestions';
  state: VocabularySuggestionsState;
  /** False when the language model wasn't reachable; null before the first run. */
  usedLanguageModel?: Maybe<Scalars['Boolean']['output']>;
};

export type ListeningResource = Resource & {
  __typename?: 'ListeningResource';
  /** The transcript. Audio tracks and timings arrive in Phase 3. */
  body: Scalars['RichText']['output'];
  cefrLevel?: Maybe<CefrLevel>;
  examLabels: Array<ExamLabel>;
  exerciseSets: Array<ExerciseSet>;
  id: Scalars['ID']['output'];
  kind: ResourceKind;
  locale: Scalars['String']['output'];
  publishedAt: Scalars['DateTime']['output'];
  revisionNo: Scalars['Int']['output'];
  slug: Scalars['String']['output'];
  summary?: Maybe<Scalars['String']['output']>;
  title: Scalars['String']['output'];
  topics: Array<Topic>;
};

export type LocalAi = {
  __typename?: 'LocalAi';
  freeDiskGb: Scalars['Float']['output'];
  /** This Mac's memory. */
  memoryGb: Scalars['Float']['output'];
  models: Array<LocalAiModel>;
  slots: Array<LocalAiSlot>;
};

export type LocalAiModel = {
  __typename?: 'LocalAiModel';
  downloadError?: Maybe<Scalars['String']['output']>;
  downloaded: Scalars['Boolean']['output'];
  /** How much of a running download is done (0–1); null when none runs. */
  downloading?: Maybe<Scalars['Float']['output']>;
  file: Scalars['String']['output'];
  id: Scalars['ID']['output'];
  /** About how much memory it uses while running. */
  memoryGb: Scalars['Float']['output'];
  name: Scalars['String']['output'];
  note: Scalars['String']['output'];
  sizeGb: Scalars['Float']['output'];
};

export type LocalAiSlot = {
  __typename?: 'LocalAiSlot';
  /** Why it failed (the end of llama-server's output). */
  error?: Maybe<Scalars['String']['output']>;
  /** Started by hand, outside the switcher. */
  external: Scalars['Boolean']['output'];
  id: LocalAiSlotId;
  /** The model's id (from LocalAi.models); null when off, or when a model started by hand isn't on the list. */
  model?: Maybe<Scalars['ID']['output']>;
  port: Scalars['Int']['output'];
  /** When the state last changed. */
  since: Scalars['DateTime']['output'];
  state: LocalAiState;
};

/** The two places a model runs, each on a fixed port the apps know. */
export type LocalAiSlotId =
  /** Port 8400 (LLM_BASE_URL): Speaking, Writing, vocabulary, the dictionary. */
  | 'MAIN'
  /** Port 8401 (CHUNK_LLM_BASE_URL, CORRECT_LLM_BASE_URL): chunk translations, Writing corrections, Build your answer. */
  | 'SMALL';

export type LocalAiState =
  | 'FAILED'
  | 'OFF'
  | 'READY'
  | 'STARTING'
  | 'STOPPING';

/**
 * Creates a sense (and its entry, given headword and kind), or edits a sense's draft. Editing a sense with no
 * draft starts a new draft revision; the published one is never changed.
 */
export type ManageLexicalSenseInput = {
  cefrLevel?: InputMaybe<CefrLevel>;
  definition: Scalars['String']['input'];
  /** For a new sense: its entry, or headword + kind to create one. */
  entryId?: InputMaybe<Scalars['ID']['input']>;
  examples?: Array<LexicalExampleInput>;
  headword?: InputMaybe<Scalars['String']['input']>;
  kind?: InputMaybe<LexicalEntryKind>;
  /** Required when editing an existing draft. */
  lockVersion?: InputMaybe<Scalars['Int']['input']>;
  partOfSpeech: Scalars['String']['input'];
  pronunciations?: Array<PronunciationInput>;
  register?: InputMaybe<Scalars['String']['input']>;
  /** An existing sense to edit. Omit to create one. */
  senseId?: InputMaybe<Scalars['ID']['input']>;
  senseKey: Scalars['String']['input'];
  siteId: Scalars['ID']['input'];
  translations?: Array<TranslationInput>;
  usageNote?: InputMaybe<Scalars['String']['input']>;
};

export type MatchAnswer = {
  __typename?: 'MatchAnswer';
  itemId: Scalars['String']['output'];
  optionId: Scalars['ID']['output'];
};

export type MatchAnswerInput = {
  itemId: Scalars['String']['input'];
  optionId: Scalars['ID']['input'];
};

export type MatchesAnswer = {
  __typename?: 'MatchesAnswer';
  matches: Array<MatchAnswer>;
};

export type MatchingItem = {
  __typename?: 'MatchingItem';
  itemId: Scalars['String']['output'];
  text: Scalars['String']['output'];
};

/** Match each item (paragraph, statement, sentence beginning) to one option. One mark per item. */
export type MatchingQuestion = Question & {
  __typename?: 'MatchingQuestion';
  id: Scalars['ID']['output'];
  items: Array<MatchingItem>;
  options: Array<QuestionOption>;
  points: Scalars['Int']['output'];
  position: Scalars['Int']['output'];
  /** An option may be the answer for more than one item. */
  reuse: Scalars['Boolean']['output'];
  type: QuestionType;
  variant: MatchingVariant;
};

export type MatchingVariant =
  | 'FEATURES'
  | 'HEADINGS'
  | 'INFORMATION'
  | 'SENTENCE_ENDINGS';

export type MediaUpload = {
  __typename?: 'MediaUpload';
  objectKey: Scalars['String']['output'];
  uploadUrl: Scalars['String']['output'];
};

export type Membership = {
  __typename?: 'Membership';
  role: SiteRole;
  site: Site;
};

/** Choose TWO (or more) letters: one mark per correct letter. */
export type MultipleChoiceQuestion = Question & {
  __typename?: 'MultipleChoiceQuestion';
  choose: Scalars['Int']['output'];
  id: Scalars['ID']['output'];
  options: Array<QuestionOption>;
  points: Scalars['Int']['output'];
  position: Scalars['Int']['output'];
  stem: Scalars['String']['output'];
  type: QuestionType;
};

export type Mutation = {
  __typename?: 'Mutation';
  /** Editors: add the word bank (NGSL and NAWL, ~3,770 common words; ADR 0045) to the dictionary. New words are voiced (uses ElevenLabs characters). */
  addDictionaryWordBank: WordBankAdded;
  /** Editors: add the words and vocabulary items of published lessons that have none yet (voicing them uses credits). Returns how many lessons. */
  addDictionaryWordsFromPublished: Scalars['Int']['output'];
  /**
   * Editors: read a vocabulary sheet into the lesson. `language` is the native language its meanings and translations
   * are written in (vi, fr, de). Items already there are updated and go back to draft.
   */
  addLexicalSheet: LexicalSheetRead;
  /**
   * Editors, "Apply" in the Script step (ADR 0035): keep a reading's translation languages (vi, fr, de) and start the
   * work on the saved script: each language's translation, then Analysis Mode, then each language's chunks.
   */
  applyTranslation: Scalars['Boolean']['output'];
  /** Editors: approve sentences' analyses, with their corrections. Returns how many were approved. */
  approveAnalyses: Scalars['Int']['output'];
  /** Editors: keep a finished voice-over; only approved ones go live. */
  approveAudioTrack: AudioTrack;
  /** Editors: approve sentences' chunk translations, with their edits. Returns how many were approved. */
  approveChunkTranslations: Scalars['Int']['output'];
  /** Editors: approve items (with the kind chosen). Returns how many were approved. */
  approveLexicalItems: Scalars['Int']['output'];
  /** Editors: add the chosen drafted questions to the draft's exercises (one set per question type). */
  approveQuestionSuggestions: EditorialResource;
  /** Admins: approve a question's sets of sample answers (one to three), with their edits. */
  approveSpeakingSamples: SpeakingBankQuestion;
  /** Editors: approve translations, with their edits. Returns how many were approved. */
  approveTranslations: Scalars['Int']['output'];
  /** Editors: link the chosen suggestions in the text as key words (new items are added to the word bank as drafts). */
  approveVocabularySuggestions: EditorialResource;
  /** Admins: approve a question's hints in one language, with their edits. */
  approveWritingHints: WritingBankQuestion;
  /** Admins: approve a question's sample answers, with their edits. */
  approveWritingSamples: WritingBankQuestion;
  /** Admins: take the resource off the site. Its revisions are kept. */
  archiveResource: EditorialResource;
  /** Owners and admins: makes a draft reading lesson now and writes it in the background. Returns the lesson's id. */
  autoCreateLesson: Scalars['ID']['output'];
  /** Owners and admins: writes an Auto Create lesson again after the writing failed (its script must still be empty). */
  autoWriteLessonAgain: Scalars['Boolean']['output'];
  /** Admins: one action on up to 200 chosen questions; those it doesn't apply to are skipped. */
  batchWritingQuestions: WritingBatchResult;
  /**
   * Anyone: build your own answer. The learner's ideas for an approved question, one per line (1 to 12), become one
   * finished spoken answer at the question's level by Qwen3-4B, keeping their ideas, with the fixes made to their words
   * and a tip. Nothing is stored. Rate-limited.
   */
  buildSpeakingAnswer: BuiltSpeakingAnswer;
  /**
   * Anyone: the AI friend's next message at the level and on the topic, and the correction of the learner's new
   * message (at most 60 words; the last 10 messages as context). No message: the friend opens the chat. Nothing is
   * stored. Public and rate-limited; UNAVAILABLE when the local AI isn't running.
   */
  chatTurn: ChatTurn;
  /** Build a sentence: the learner's sentence checked for mistakes and for every prompt word. Public and rate-limited. */
  checkBuiltSentence: BuiltSentenceCheck;
  /**
   * Marks one paragraph's mistakes (the website checks a text a paragraph at a time). Both writing modes allow up to
   * 300 words. Public and rate-limited; UNAVAILABLE when the checker isn't running.
   */
  checkWriting: WritingCorrection;
  claimJob?: Maybe<ClaimedJob>;
  completeJob: Scalars['Boolean']['output'];
  createJobUpload: MediaUpload;
  /** Editors: a new resource with its first draft. */
  createResource: EditorialResource;
  deleteAudioTrack: Scalars['Boolean']['output'];
  /** Editors: remove items from the lesson. Returns how many were removed. */
  deleteLexicalItems: Scalars['Int']['output'];
  /**
   * Admins and owners: delete a lesson for good, with every revision, its questions, vocabulary, translations and
   * voice-overs. A lesson that was ever published (live or archived) needs confirmPublished: true, else CONFLICT.
   * Returns the deleted id.
   */
  deleteResource: Scalars['ID']['output'];
  /** Admins: reject (delete) one or more prompts. Returns how many were deleted. */
  deleteSentencePrompts: Scalars['Int']['output'];
  /** Admins: reject (delete) a question, with its sample answers. */
  deleteSpeakingQuestion: Scalars['Boolean']['output'];
  /** Admins: reject (delete) a question, with its hints and sample answers. */
  deleteWritingQuestion: Scalars['Boolean']['output'];
  /** Downloads a listed model into ~/models (in the background). */
  downloadLocalModel: LocalAi;
  /** Editors: draft the analysis of the sentences that have none (redoDrafts: unapproved ones too). In the background. */
  draftAnalysis: Scalars['Boolean']['output'];
  /** Editors: translate the chunks of analysed sentences without fitting translations (redoDrafts: unapproved too). */
  draftChunkTranslations: Scalars['Boolean']['output'];
  failJob: Scalars['Boolean']['output'];
  /** Admins: the local AI (the main model) drafts up to 20 new prompts for the level and topic, in the background. */
  generateSentencePrompts: Scalars['Boolean']['output'];
  /**
   * Admins: the local language model (Qwen3-14B) drafts up to 10 new questions for the level and part (in the
   * background). `auto`: make each one's sample answers when it's approved, and whether they go live without a check.
   */
  generateSpeakingQuestions: Scalars['Boolean']['output'];
  /**
   * Admins: draft three sets of natural and academic sample answers for an approved question (in the background). With
   * `set` (0, 1 or 2), only that set is written again, different from the others, which are kept. Either way the sample
   * answers go back to draft for a check.
   */
  generateSpeakingSamples: Scalars['Boolean']['output'];
  /**
   * Admins: Qwen3-14B translates every saved sample answer (all sets, natural and academic) into these languages (vi, fr,
   * de), in the background. Learners see them at once; they replace earlier translations in those languages.
   */
  generateSpeakingTranslations: Scalars['Boolean']['output'];
  /**
   * Admins: one ElevenLabs voice reads all of an approved question's sample answers (every set, natural and academic),
   * in the background. Uses ElevenLabs credits; replaces the question's earlier voice.
   */
  generateSpeakingVoice: Scalars['Boolean']['output'];
  /** Admins: draft hints for an approved question in vi, fr or de (in the background). */
  generateWritingHints: Scalars['Boolean']['output'];
  /**
   * Admins: the local language model drafts up to 10 new questions for the level (in the background). `auto`: hints
   * and sample answers to make for each one when it's approved, and whether they go live without a check.
   */
  generateWritingQuestions: Scalars['Boolean']['output'];
  /** Admins: draft natural and academic sample answers for an approved question (in the background). */
  generateWritingSamples: Scalars['Boolean']['output'];
  /** Grades answers on the server. Nothing is stored: practice is anonymous in the MVP. */
  gradePractice: PracticeResult;
  /**
   * Admins: add an uploaded question pack (up to 50 questions) at a level and part, as drafts, each with its hints and
   * sample answers (kept and approved with the question). Questions the bank already has are skipped.
   */
  importSpeakingQuestions: SpeakingImportResult;
  /** Editors: link each analysed chunk to its piece of the translations (redo: all again). In the background. */
  linkTranslationChunks: Scalars['Boolean']['output'];
  /** Editors: the words' details (ADR 0044, 0045). `approve`: let that many more chunks of 10 words run (up to 50 ahead); `retryFailed`: try the words the AI couldn't do again; `entryId`: make that one word's again at once. */
  makeDictionaryDetails: DictionaryDetailsProgress;
  manageLexicalSense: EditorialSense;
  /**
   * Build a sentence: up to 5 random approved prompts from the sentence bank for the level and topic (no topic: all
   * topics mixed), not those in `exclude` (already practised) while there are others (ADR 0048). When the bank has
   * none, Qwen3-4B writes 5 live (for a random topic when none is given). Public and rate-limited.
   */
  newSentencePrompts: Array<SentencePrompt>;
  /** A new question to answer, written for the level (A1 is asked as A2, C2 as C1). Public and rate-limited. */
  newWritingQuestion: Scalars['String']['output'];
  /** Editors: make whatever the automatic translation and grammar are still missing (after the local AI was down). */
  prepareAgain: Scalars['Boolean']['output'];
  publishLexicalSense: EditorialSense;
  /** Admins and owners: publish a draft straight away, without the review queue. Recorded in the audit log. */
  publishNow: EditorialResource;
  /** Reviewers: publish the reviewed draft. The previous published revision is superseded, never changed. */
  publishResource: EditorialResource;
  /** Editors: take drafted questions off the list. */
  rejectQuestionSuggestions: Scalars['Boolean']['output'];
  /** Editors: take suggestions off the list (they aren't suggested again for this lesson). */
  rejectVocabularySuggestions: Scalars['Boolean']['output'];
  /**
   * The worker: keeps a long job claimed. `done` and `total` (optional, together) say how far it has got, e.g. 3 of 12
   * answers translated, for admins watching it.
   */
  renewJobLease: Scalars['Boolean']['output'];
  /** Worker only: it's resting its local AI until then to let the computer cool down (ADR 0028); null: it's back. */
  reportWorkerRest: Scalars['Boolean']['output'];
  /** Editors: one voice-over of the draft's HOST1/HOST2 conversation, each host with their own voice. */
  requestConversationVoiceover: Array<AudioTrack>;
  /** Editors: start a voice-over of the draft's text for each voice (at most 4 at a time). Runs in the background. */
  requestVoiceovers: Array<AudioTrack>;
  /** Editors: resume voicing after the credit stop (credits are checked again first). */
  resumeDictionaryVoicing: Scalars['Boolean']['output'];
  /** Reviewers: send it back to the editor. */
  returnToDraft: EditorialResource;
  /** The teacher's comment on the whole text and, for an answer, whether it answers the question. */
  reviewWriting: WritingReview;
  /** Editors: voice words again in the current voices; `all` voices every word again (uses credits). */
  revoiceDictionaryEntries: Scalars['Int']['output'];
  /** A paragraph's natural and academic versions, written when the learner asks. */
  rewriteWriting: WritingRewrites;
  /** Editors: replace the draft's exercises. Validated as a whole. */
  saveExerciseSets: EditorialResource;
  /** Editors: the UK and US voices words are said in. */
  setDictionaryVoices: Scalars['Boolean']['output'];
  /** Admins: approve, archive or return to drafts one or more prompts. Returns how many changed. */
  setSentencePromptStatus: Scalars['Int']['output'];
  /** Admins: approve, archive or return a question to drafts. Approving starts the sample answers it was made with. */
  setSpeakingQuestionStatus: SpeakingBankQuestion;
  /** Admins: approve, archive or return a question to drafts. Approving starts the hints and samples it was made with. */
  setWritingQuestionStatus: WritingBankQuestion;
  /** Editors: a new draft copied from the published revision (exercises included). */
  startDraft: EditorialResource;
  /** Editors: hand the draft to a reviewer. */
  submitForReview: EditorialResource;
  /**
   * Editors: ask the local AI for more items from the saved script, with meanings in `language` (vi, fr, de). They
   * join the lesson as AI drafts for an owner or admin to approve.
   */
  suggestLexicalItems: Scalars['Boolean']['output'];
  /** Editors: draft questions about the draft's saved script (it needs a few sentences). Runs in the background. */
  suggestQuestions: Scalars['Boolean']['output'];
  /** Editors: look for vocabulary in the draft's saved script (its text must not be empty). Runs in the background. */
  suggestVocabulary: Scalars['Boolean']['output'];
  /** Stops what runs in the place and starts the model there (it loads in the background); a null model turns it off. */
  switchLocalModel: LocalAi;
  /** Editors: translate the draft's sentences that have none yet (redoDrafts: unapproved ones too). In the background. */
  translateDraft: Scalars['Boolean']['output'];
  /** Editors: correct an entry (every lesson using the word shows the change). */
  updateDictionaryEntry: DictionaryEntry;
  updateDraft: EditorialResource;
  /** Admins: edit a prompt, its model answer and its topic. */
  updateSentencePrompt: SentenceBankPrompt;
  /** Admins: replace a question's hints (null removes them). */
  updateSpeakingHints: SpeakingBankQuestion;
  /** Admins: edit a question's text, a part 2 card's prompts, or its topic. */
  updateSpeakingQuestion: SpeakingBankQuestion;
  /** Admins: correct one translation of one sample answer. */
  updateSpeakingTranslation: SpeakingBankQuestion;
  /** Admins: edit a question's text or topic. */
  updateWritingQuestion: WritingBankQuestion;
  /** Ideas, useful words, sentence structures and a starter for a question, translated into vi, fr or de. */
  writingHints: WritingHints;
};


export type MutationAddDictionaryWordBankArgs = {
  siteId: Scalars['ID']['input'];
};


export type MutationAddDictionaryWordsFromPublishedArgs = {
  siteId: Scalars['ID']['input'];
};


export type MutationAddLexicalSheetArgs = {
  language: Scalars['String']['input'];
  localizationId: Scalars['ID']['input'];
  sheet: Scalars['String']['input'];
};


export type MutationApplyTranslationArgs = {
  locales: Array<Scalars['String']['input']>;
  localizationId: Scalars['ID']['input'];
};


export type MutationApproveAnalysesArgs = {
  items: Array<AnalysisApproval>;
  localizationId: Scalars['ID']['input'];
};


export type MutationApproveAudioTrackArgs = {
  id: Scalars['ID']['input'];
};


export type MutationApproveChunkTranslationsArgs = {
  items: Array<ChunkTranslationApproval>;
  locale: Scalars['String']['input'];
  localizationId: Scalars['ID']['input'];
};


export type MutationApproveLexicalItemsArgs = {
  items: Array<LexicalItemApproval>;
  localizationId: Scalars['ID']['input'];
};


export type MutationApproveQuestionSuggestionsArgs = {
  ids: Array<Scalars['ID']['input']>;
  localizationId: Scalars['ID']['input'];
  lockVersion: Scalars['Int']['input'];
};


export type MutationApproveSpeakingSamplesArgs = {
  id: Scalars['ID']['input'];
  samples: Array<WritingSamplesInput>;
  siteId: Scalars['ID']['input'];
};


export type MutationApproveTranslationsArgs = {
  items: Array<TranslationApproval>;
  localizationId: Scalars['ID']['input'];
};


export type MutationApproveVocabularySuggestionsArgs = {
  ids: Array<Scalars['ID']['input']>;
  localizationId: Scalars['ID']['input'];
  lockVersion: Scalars['Int']['input'];
};


export type MutationApproveWritingHintsArgs = {
  hints: WritingHintsInput;
  id: Scalars['ID']['input'];
  locale: Scalars['String']['input'];
  siteId: Scalars['ID']['input'];
};


export type MutationApproveWritingSamplesArgs = {
  id: Scalars['ID']['input'];
  samples: WritingSamplesInput;
  siteId: Scalars['ID']['input'];
};


export type MutationArchiveResourceArgs = {
  resourceId: Scalars['ID']['input'];
};


export type MutationAutoCreateLessonArgs = {
  input: AutoLessonInput;
};


export type MutationAutoWriteLessonAgainArgs = {
  localizationId: Scalars['ID']['input'];
};


export type MutationBatchWritingQuestionsArgs = {
  action: WritingBatchAction;
  ids: Array<Scalars['ID']['input']>;
  locales?: InputMaybe<Array<Scalars['String']['input']>>;
  siteId: Scalars['ID']['input'];
};


export type MutationBuildSpeakingAnswerArgs = {
  ideas: Array<Scalars['String']['input']>;
  questionId: Scalars['ID']['input'];
};


export type MutationChatTurnArgs = {
  history: Array<ChatMessageInput>;
  level: CefrLevel;
  message?: InputMaybe<Scalars['String']['input']>;
  topic: ChatTopic;
};


export type MutationCheckBuiltSentenceArgs = {
  prompt: Scalars['String']['input'];
  sentence: Scalars['String']['input'];
};


export type MutationCheckWritingArgs = {
  text: Scalars['String']['input'];
};


export type MutationClaimJobArgs = {
  types: Array<Scalars['String']['input']>;
};


export type MutationCompleteJobArgs = {
  claimToken: Scalars['String']['input'];
  jobId: Scalars['ID']['input'];
  result: Scalars['JobPayload']['input'];
};


export type MutationCreateJobUploadArgs = {
  claimToken: Scalars['String']['input'];
  contentType: Scalars['String']['input'];
  jobId: Scalars['ID']['input'];
};


export type MutationCreateResourceArgs = {
  input: CreateResourceInput;
};


export type MutationDeleteAudioTrackArgs = {
  id: Scalars['ID']['input'];
};


export type MutationDeleteLexicalItemsArgs = {
  ids: Array<Scalars['ID']['input']>;
  localizationId: Scalars['ID']['input'];
};


export type MutationDeleteResourceArgs = {
  confirmPublished?: Scalars['Boolean']['input'];
  resourceId: Scalars['ID']['input'];
};


export type MutationDeleteSentencePromptsArgs = {
  ids: Array<Scalars['ID']['input']>;
  siteId: Scalars['ID']['input'];
};


export type MutationDeleteSpeakingQuestionArgs = {
  id: Scalars['ID']['input'];
  siteId: Scalars['ID']['input'];
};


export type MutationDeleteWritingQuestionArgs = {
  id: Scalars['ID']['input'];
  siteId: Scalars['ID']['input'];
};


export type MutationDownloadLocalModelArgs = {
  model: Scalars['ID']['input'];
  siteId: Scalars['ID']['input'];
};


export type MutationDraftAnalysisArgs = {
  localizationId: Scalars['ID']['input'];
  redoDrafts?: InputMaybe<Scalars['Boolean']['input']>;
};


export type MutationDraftChunkTranslationsArgs = {
  locale: Scalars['String']['input'];
  localizationId: Scalars['ID']['input'];
  redoDrafts?: InputMaybe<Scalars['Boolean']['input']>;
};


export type MutationFailJobArgs = {
  claimToken: Scalars['String']['input'];
  error: Scalars['String']['input'];
  jobId: Scalars['ID']['input'];
  retryable: Scalars['Boolean']['input'];
};


export type MutationGenerateSentencePromptsArgs = {
  count: Scalars['Int']['input'];
  level: CefrLevel;
  siteId: Scalars['ID']['input'];
  topic: SentenceTopic;
};


export type MutationGenerateSpeakingQuestionsArgs = {
  auto?: InputMaybe<SpeakingBankAutoInput>;
  count: Scalars['Int']['input'];
  level: CefrLevel;
  part: SpeakingPart;
  siteId: Scalars['ID']['input'];
  topic?: InputMaybe<Scalars['String']['input']>;
};


export type MutationGenerateSpeakingSamplesArgs = {
  id: Scalars['ID']['input'];
  set?: InputMaybe<Scalars['Int']['input']>;
  siteId: Scalars['ID']['input'];
};


export type MutationGenerateSpeakingTranslationsArgs = {
  id: Scalars['ID']['input'];
  locales: Array<Scalars['String']['input']>;
  siteId: Scalars['ID']['input'];
};


export type MutationGenerateSpeakingVoiceArgs = {
  id: Scalars['ID']['input'];
  siteId: Scalars['ID']['input'];
  voiceId: Scalars['ID']['input'];
};


export type MutationGenerateWritingHintsArgs = {
  id: Scalars['ID']['input'];
  locale: Scalars['String']['input'];
  siteId: Scalars['ID']['input'];
};


export type MutationGenerateWritingQuestionsArgs = {
  auto?: InputMaybe<WritingBankAutoInput>;
  count: Scalars['Int']['input'];
  level: CefrLevel;
  siteId: Scalars['ID']['input'];
  topic?: InputMaybe<Scalars['String']['input']>;
};


export type MutationGenerateWritingSamplesArgs = {
  id: Scalars['ID']['input'];
  siteId: Scalars['ID']['input'];
};


export type MutationGradePracticeArgs = {
  input: GradePracticeInput;
};


export type MutationImportSpeakingQuestionsArgs = {
  level: CefrLevel;
  part: SpeakingPart;
  questions: Array<SpeakingImportQuestionInput>;
  siteId: Scalars['ID']['input'];
  topic?: InputMaybe<Scalars['String']['input']>;
};


export type MutationLinkTranslationChunksArgs = {
  locale: Scalars['String']['input'];
  localizationId: Scalars['ID']['input'];
  redo?: InputMaybe<Scalars['Boolean']['input']>;
};


export type MutationMakeDictionaryDetailsArgs = {
  approve?: InputMaybe<Scalars['Int']['input']>;
  entryId?: InputMaybe<Scalars['ID']['input']>;
  retryFailed?: InputMaybe<Scalars['Boolean']['input']>;
  siteId: Scalars['ID']['input'];
};


export type MutationManageLexicalSenseArgs = {
  input: ManageLexicalSenseInput;
};


export type MutationNewSentencePromptsArgs = {
  exclude?: InputMaybe<Array<Scalars['ID']['input']>>;
  level: CefrLevel;
  topic?: InputMaybe<SentenceTopic>;
};


export type MutationNewWritingQuestionArgs = {
  level: CefrLevel;
};


export type MutationPrepareAgainArgs = {
  localizationId: Scalars['ID']['input'];
};


export type MutationPublishLexicalSenseArgs = {
  lockVersion: Scalars['Int']['input'];
  senseId: Scalars['ID']['input'];
};


export type MutationPublishNowArgs = {
  localizationId: Scalars['ID']['input'];
  lockVersion: Scalars['Int']['input'];
};


export type MutationPublishResourceArgs = {
  localizationId: Scalars['ID']['input'];
  lockVersion: Scalars['Int']['input'];
};


export type MutationRejectQuestionSuggestionsArgs = {
  ids: Array<Scalars['ID']['input']>;
  localizationId: Scalars['ID']['input'];
};


export type MutationRejectVocabularySuggestionsArgs = {
  ids: Array<Scalars['ID']['input']>;
  localizationId: Scalars['ID']['input'];
};


export type MutationRenewJobLeaseArgs = {
  claimToken: Scalars['String']['input'];
  done?: InputMaybe<Scalars['Int']['input']>;
  jobId: Scalars['ID']['input'];
  total?: InputMaybe<Scalars['Int']['input']>;
};


export type MutationReportWorkerRestArgs = {
  until?: InputMaybe<Scalars['DateTime']['input']>;
};


export type MutationRequestConversationVoiceoverArgs = {
  input: ConversationVoiceoverInput;
};


export type MutationRequestVoiceoversArgs = {
  localizationId: Scalars['ID']['input'];
  voiceIds: Array<Scalars['ID']['input']>;
};


export type MutationResumeDictionaryVoicingArgs = {
  siteId: Scalars['ID']['input'];
};


export type MutationReturnToDraftArgs = {
  localizationId: Scalars['ID']['input'];
  lockVersion: Scalars['Int']['input'];
  note?: InputMaybe<Scalars['String']['input']>;
};


export type MutationReviewWritingArgs = {
  question?: InputMaybe<Scalars['String']['input']>;
  text: Scalars['String']['input'];
};


export type MutationRevoiceDictionaryEntriesArgs = {
  all?: InputMaybe<Scalars['Boolean']['input']>;
  ids?: InputMaybe<Array<Scalars['ID']['input']>>;
  siteId: Scalars['ID']['input'];
};


export type MutationRewriteWritingArgs = {
  question?: InputMaybe<Scalars['String']['input']>;
  text: Scalars['String']['input'];
};


export type MutationSaveExerciseSetsArgs = {
  localizationId: Scalars['ID']['input'];
  lockVersion: Scalars['Int']['input'];
  sets: Scalars['ExercisePayload']['input'];
};


export type MutationSetDictionaryVoicesArgs = {
  siteId: Scalars['ID']['input'];
  voiceUk: Scalars['String']['input'];
  voiceUs: Scalars['String']['input'];
};


export type MutationSetSentencePromptStatusArgs = {
  ids: Array<Scalars['ID']['input']>;
  siteId: Scalars['ID']['input'];
  status: WritingQuestionStatus;
};


export type MutationSetSpeakingQuestionStatusArgs = {
  id: Scalars['ID']['input'];
  siteId: Scalars['ID']['input'];
  status: WritingQuestionStatus;
};


export type MutationSetWritingQuestionStatusArgs = {
  id: Scalars['ID']['input'];
  siteId: Scalars['ID']['input'];
  status: WritingQuestionStatus;
};


export type MutationStartDraftArgs = {
  localizationId: Scalars['ID']['input'];
};


export type MutationSubmitForReviewArgs = {
  localizationId: Scalars['ID']['input'];
  lockVersion: Scalars['Int']['input'];
};


export type MutationSuggestLexicalItemsArgs = {
  language: Scalars['String']['input'];
  localizationId: Scalars['ID']['input'];
};


export type MutationSuggestQuestionsArgs = {
  localizationId: Scalars['ID']['input'];
};


export type MutationSuggestVocabularyArgs = {
  localizationId: Scalars['ID']['input'];
};


export type MutationSwitchLocalModelArgs = {
  model?: InputMaybe<Scalars['ID']['input']>;
  siteId: Scalars['ID']['input'];
  slot: LocalAiSlotId;
};


export type MutationTranslateDraftArgs = {
  locale: Scalars['String']['input'];
  localizationId: Scalars['ID']['input'];
  redoDrafts?: InputMaybe<Scalars['Boolean']['input']>;
};


export type MutationUpdateDictionaryEntryArgs = {
  id: Scalars['ID']['input'];
  input: DictionaryEntryInput;
  siteId: Scalars['ID']['input'];
};


export type MutationUpdateDraftArgs = {
  input: UpdateDraftInput;
};


export type MutationUpdateSentencePromptArgs = {
  answer: Scalars['String']['input'];
  id: Scalars['ID']['input'];
  prompt: Scalars['String']['input'];
  siteId: Scalars['ID']['input'];
  topic: SentenceTopic;
};


export type MutationUpdateSpeakingHintsArgs = {
  hints?: InputMaybe<SpeakingHintsInput>;
  id: Scalars['ID']['input'];
  siteId: Scalars['ID']['input'];
};


export type MutationUpdateSpeakingQuestionArgs = {
  id: Scalars['ID']['input'];
  prompts?: InputMaybe<Array<Scalars['String']['input']>>;
  siteId: Scalars['ID']['input'];
  text: Scalars['String']['input'];
  topic?: InputMaybe<Scalars['String']['input']>;
};


export type MutationUpdateSpeakingTranslationArgs = {
  id: Scalars['ID']['input'];
  kind: SpeakingAnswerKind;
  locale: Scalars['String']['input'];
  set: Scalars['Int']['input'];
  siteId: Scalars['ID']['input'];
  text: Scalars['String']['input'];
};


export type MutationUpdateWritingQuestionArgs = {
  id: Scalars['ID']['input'];
  siteId: Scalars['ID']['input'];
  text: Scalars['String']['input'];
  topic?: InputMaybe<Scalars['String']['input']>;
};


export type MutationWritingHintsArgs = {
  language?: InputMaybe<Scalars['String']['input']>;
  level: CefrLevel;
  question: Scalars['String']['input'];
};

/** For cursor pagination: pass endCursor as `after` to get the next page. */
export type PageInfo = {
  __typename?: 'PageInfo';
  endCursor?: Maybe<Scalars['String']['output']>;
  hasNextPage: Scalars['Boolean']['output'];
};

/**
 * One answer: optionId (single choice), optionIds (multiple choice), judgement (TFNG, YNNG), matches (matching),
 * gaps (gap fill, completion) or text (short answer).
 */
export type PracticeAnswerInput = {
  gaps?: InputMaybe<Array<GapAnswerInput>>;
  judgement?: InputMaybe<Judgement>;
  matches?: InputMaybe<Array<MatchAnswerInput>>;
  optionId?: InputMaybe<Scalars['ID']['input']>;
  optionIds?: InputMaybe<Array<Scalars['ID']['input']>>;
  questionId: Scalars['ID']['input'];
  text?: InputMaybe<Scalars['String']['input']>;
};

export type PracticeResult = {
  __typename?: 'PracticeResult';
  exerciseSetId: Scalars['ID']['output'];
  maxScore: Scalars['Int']['output'];
  questions: Array<QuestionResult>;
  score: Scalars['Int']['output'];
};

/**
 * How far a reading's automatic translation and grammar have got (ADR 0032, 0034, 0035): each chosen language's
 * sentence translation, then Analysis Mode, then each one's chunk-by-chunk translation, each approved as it comes, one step at
 * a time with a pause after each (ADR 0033).
 */
export type Preparation = {
  __typename?: 'Preparation';
  analysed: Scalars['Int']['output'];
  languages: Array<PreparationLanguage>;
  /** The chosen translation languages, in order. */
  locales: Array<Scalars['String']['output']>;
  /** The script's sentences. */
  sentences: Scalars['Int']['output'];
  /** Whether Apply has started it for this draft (any step queued or made). */
  started: Scalars['Boolean']['output'];
  /** When the waiting step starts (the pause before it), if it hasn't yet. */
  startsAt?: Maybe<Scalars['DateTime']['output']>;
  /** The step under way, or waiting out the pause before it. */
  step?: Maybe<PreparationStep>;
  /** That step's language (none for Analysis Mode). */
  stepLocale?: Maybe<Scalars['String']['output']>;
  /** Analysed sentences whose parse looked doubtful: worth a look. */
  unsure: Scalars['Int']['output'];
  /** When everything is done: the voice-over opens after a last pause, at this time. */
  voiceOverAt?: Maybe<Scalars['DateTime']['output']>;
  /** True while any of it is still being made or waiting its turn: publishing waits. */
  working: Scalars['Boolean']['output'];
};

/** One translation language's part of the automatic work. */
export type PreparationLanguage = {
  __typename?: 'PreparationLanguage';
  /** Analysed sentences with chunks to translate. */
  chunkable: Scalars['Int']['output'];
  chunked: Scalars['Int']['output'];
  /** vi, fr or de. */
  locale: Scalars['String']['output'];
  /** Sentences with an approved translation. */
  translated: Scalars['Int']['output'];
  /** False when the local language model didn't answer this language's last translation. */
  usedLanguageModel?: Maybe<Scalars['Boolean']['output']>;
};

/** The steps of a reading's automatic translation and grammar, in order (ADR 0033–0035). */
export type PreparationStep =
  | 'ANALYSIS'
  | 'CHUNKS'
  | 'LINKS'
  | 'TRANSLATE';

export type Pronunciation = {
  __typename?: 'Pronunciation';
  /** BCP 47 accent label, e.g. en-GB or en-US. */
  accent: Scalars['String']['output'];
  ipa: Scalars['String']['output'];
};

export type PronunciationInput = {
  accent: Scalars['String']['input'];
  ipa: Scalars['String']['input'];
};

/** A chunk and its translation, for learners (code points from the sentence's start). */
export type PublicChunk = {
  __typename?: 'PublicChunk';
  end: Scalars['Int']['output'];
  role: SentenceRole;
  start: Scalars['Int']['output'];
  text: Scalars['String']['output'];
};

/** An approved chunk-by-chunk translation of one sentence of a published lesson. */
export type PublicChunkTranslation = {
  __typename?: 'PublicChunkTranslation';
  blockId: Scalars['String']['output'];
  chunks: Array<PublicChunk>;
  end: Scalars['Int']['output'];
  locale: Scalars['String']['output'];
  start: Scalars['Int']['output'];
};

/** An approved item of a published lesson, for the learner's Lexical Vocabulary tab. */
export type PublicLexicalItem = LexicalItemContent & {
  __typename?: 'PublicLexicalItem';
  /** The item said aloud in the site's UK and US voices (a structure says its example), once voiced. */
  audioUk?: Maybe<Scalars['String']['output']>;
  audioUs?: Maybe<Scalars['String']['output']>;
  definition?: Maybe<Scalars['String']['output']>;
  examples: Array<LexicalItemExample>;
  id: Scalars['ID']['output'];
  kind: LexicalItemKind;
  languages: Array<LexicalItemLanguage>;
  pairedWith?: Maybe<Scalars['String']['output']>;
  partOfSpeech?: Maybe<Scalars['String']['output']>;
  pronunciation?: Maybe<Scalars['String']['output']>;
  question?: Maybe<Scalars['String']['output']>;
  synonyms: Array<LexicalItemSynonym>;
  text: Scalars['String']['output'];
  usage?: Maybe<Scalars['String']['output']>;
};

/** An approved analysis of one sentence of a published lesson. */
export type PublicSentenceAnalysis = {
  __typename?: 'PublicSentenceAnalysis';
  blockId: Scalars['String']['output'];
  clauses: Array<SentenceClause>;
  end: Scalars['Int']['output'];
  parts: Array<SentencePart>;
  start: Scalars['Int']['output'];
};

/** An approved speaking question for a learner, with its approved sample answers. */
export type PublicSpeakingQuestion = {
  __typename?: 'PublicSpeakingQuestion';
  /** Help before answering: ideas, a way to start, useful words and sentence structures (null if none). */
  hints?: Maybe<SpeakingHints>;
  id: Scalars['ID']['output'];
  level: CefrLevel;
  part: SpeakingPart;
  prompts: Array<Scalars['String']['output']>;
  /** Its approved sets of sample answers (up to three), or null. */
  samples?: Maybe<Array<WritingSamples>>;
  text: Scalars['String']['output'];
  topic?: Maybe<Scalars['String']['output']>;
  /** The sample answers in other languages (only those that still match their answer). */
  translations: Array<SpeakingTranslation>;
  /** The sample answers read aloud (only those that still match their answer), or null. */
  voice?: Maybe<SpeakingVoice>;
};

/** An approved speaking question in the list a learner browses. */
export type PublicSpeakingQuestionItem = {
  __typename?: 'PublicSpeakingQuestionItem';
  id: Scalars['ID']['output'];
  text: Scalars['String']['output'];
  topic?: Maybe<Scalars['String']['output']>;
};

/** An approved translation of one sentence of a published lesson. */
export type PublicTranslation = {
  __typename?: 'PublicTranslation';
  blockId: Scalars['String']['output'];
  /** Each approved chunk's piece of the translation: hovering one lights up the other. */
  chunkLinks: Array<ChunkLink>;
  end: Scalars['Int']['output'];
  locale: Scalars['String']['output'];
  start: Scalars['Int']['output'];
  text: Scalars['String']['output'];
};

/** An approved bank question for a learner, with its approved hints (in the language asked) and sample answers. */
export type PublicWritingQuestion = {
  __typename?: 'PublicWritingQuestion';
  /** Approved hints in the language asked for, or null (the website then makes them live). */
  hints?: Maybe<WritingHints>;
  id: Scalars['ID']['output'];
  level: CefrLevel;
  samples?: Maybe<WritingSamples>;
  text: Scalars['String']['output'];
  topic?: Maybe<Scalars['String']['output']>;
};

/** An approved bank question in the list a learner browses. */
export type PublicWritingQuestionItem = {
  __typename?: 'PublicWritingQuestionItem';
  id: Scalars['ID']['output'];
  text: Scalars['String']['output'];
  topic?: Maybe<Scalars['String']['output']>;
};

export type Query = {
  __typename?: 'Query';
  /** Editors: entries whose word starts with `search` (the newest when empty), at most `first` (100). */
  dictionaryEntries: Array<DictionaryEntry>;
  /** A card's entry (public: any word a lesson uses). */
  dictionaryEntry?: Maybe<DictionaryCard>;
  /** Editors: the Quick dictionary at a glance. */
  dictionaryOverview: DictionaryOverview;
  /** The Dictionary page: words starting with `query` (an exact match and its base forms first). `ours`: only words from the site's lessons. Rate-limited. */
  dictionarySearch: Array<DictionaryWord>;
  /** Editorial: a resource with its draft and published revisions. Members of its site only. */
  editorialResource?: Maybe<EditorialResource>;
  /** Editors: how many lessons the site has. */
  editorialResourceCount: Scalars['Int']['output'];
  /**
   * Editors: the site's lessons, newest first (at most 1000). `search` finds older ones too: titles (draft or
   * published) and web addresses containing it.
   */
  editorialResources: Array<EditorialResource>;
  /** Editorial: one sense with its draft and published revisions. */
  editorialSense?: Maybe<EditorialSense>;
  /** Editorial: the site's word bank, drafts included, optionally filtered by headword (at most 200). */
  editorialSenses: Array<EditorialSense>;
  /** A published exercise set on this site. */
  exerciseSet?: Maybe<ExerciseSet>;
  health: Health;
  lexicalEntryById?: Maybe<LexicalEntry>;
  /** Exact and fuzzy headword lookup. Only entries with a published sense. `first` is at most 50. */
  lexicalSearch: Array<LexicalEntry>;
  /** Owners and admins. UNAVAILABLE when the switcher isn't running. */
  localAi: LocalAi;
  /** Published resources on this site, newest first. `first` is at most 50. */
  publishedResources: ResourceConnection;
  /** A random approved question for the level (A1 is asked as A2, C2 as C1) and part, avoiding `exclude`; null if none. */
  randomSpeakingQuestion?: Maybe<PublicSpeakingQuestion>;
  /**
   * A random approved question for the level (A1 is asked as A2, C2 as C1), avoiding `exclude` when there are others.
   * Null when the bank has none: the website then makes one live.
   */
  randomWritingQuestion?: Maybe<PublicWritingQuestion>;
  resourceBySlug?: Maybe<Resource>;
  /** Admins: the sentence bank, filtered by level, topic and status. */
  sentenceBank: SentenceBankOverview;
  /** Editorial: whether a web address is free on the site, and the first free one like it (sasas, sasas-2...). */
  slugAvailability: SlugAvailability;
  /** Admins: the speaking bank's questions, newest first (filtered by level, part and status), and the job's state. */
  speakingBank: SpeakingBankOverview;
  /** Admins: one speaking question with its sample answers. */
  speakingBankQuestion?: Maybe<SpeakingBankQuestion>;
  /** An approved speaking question a learner picked from the list. */
  speakingQuestion?: Maybe<PublicSpeakingQuestion>;
  /** The approved questions for a level and part, for learners to browse. */
  speakingQuestions: Array<PublicSpeakingQuestionItem>;
  topics: Array<Topic>;
  /** Who is signed in (from the request's session token), or null. */
  viewer?: Maybe<Viewer>;
  /** Editorial: voices to choose from (US and UK, man or woman) and this month's character use. */
  voiceCatalog: VoiceCatalog;
  /**
   * Admins: the bank's questions, newest first, and the question-making job's state. Filters: a level, a status,
   * `noHintsIn` (no hints made, drafted or approved, in any of these languages: vi, fr, de) and `noSamples` (no sample
   * answers made at all).
   */
  writingBank: WritingBankOverview;
  /** Admins: one bank question with its hints and sample answers. */
  writingBankQuestion?: Maybe<WritingBankQuestion>;
  /** An approved question a learner picked from the list. */
  writingQuestion?: Maybe<PublicWritingQuestion>;
  /** The approved questions for a level, for learners to browse. */
  writingQuestions: Array<PublicWritingQuestionItem>;
};


export type QueryDictionaryEntriesArgs = {
  first?: InputMaybe<Scalars['Int']['input']>;
  search?: InputMaybe<Scalars['String']['input']>;
  siteId: Scalars['ID']['input'];
};


export type QueryDictionaryEntryArgs = {
  id: Scalars['ID']['input'];
};


export type QueryDictionaryOverviewArgs = {
  siteId: Scalars['ID']['input'];
};


export type QueryDictionarySearchArgs = {
  first?: InputMaybe<Scalars['Int']['input']>;
  ours?: InputMaybe<Scalars['Boolean']['input']>;
  query: Scalars['String']['input'];
};


export type QueryEditorialResourceArgs = {
  id: Scalars['ID']['input'];
};


export type QueryEditorialResourceCountArgs = {
  siteId: Scalars['ID']['input'];
};


export type QueryEditorialResourcesArgs = {
  first?: Scalars['Int']['input'];
  search?: InputMaybe<Scalars['String']['input']>;
  siteId: Scalars['ID']['input'];
};


export type QueryEditorialSenseArgs = {
  id: Scalars['ID']['input'];
};


export type QueryEditorialSensesArgs = {
  first?: Scalars['Int']['input'];
  query?: InputMaybe<Scalars['String']['input']>;
  siteId: Scalars['ID']['input'];
};


export type QueryExerciseSetArgs = {
  id: Scalars['ID']['input'];
};


export type QueryLexicalEntryByIdArgs = {
  id: Scalars['ID']['input'];
};


export type QueryLexicalSearchArgs = {
  first?: Scalars['Int']['input'];
  query: Scalars['String']['input'];
};


export type QueryLocalAiArgs = {
  siteId: Scalars['ID']['input'];
};


export type QueryPublishedResourcesArgs = {
  after?: InputMaybe<Scalars['String']['input']>;
  filter?: InputMaybe<ResourceFilter>;
  first?: Scalars['Int']['input'];
};


export type QueryRandomSpeakingQuestionArgs = {
  exclude?: InputMaybe<Array<Scalars['ID']['input']>>;
  level: CefrLevel;
  part: SpeakingPart;
};


export type QueryRandomWritingQuestionArgs = {
  exclude?: InputMaybe<Array<Scalars['ID']['input']>>;
  language?: InputMaybe<Scalars['String']['input']>;
  level: CefrLevel;
};


export type QueryResourceBySlugArgs = {
  kind: ResourceKind;
  locale?: InputMaybe<Scalars['String']['input']>;
  slug: Scalars['String']['input'];
};


export type QuerySentenceBankArgs = {
  level?: InputMaybe<CefrLevel>;
  siteId: Scalars['ID']['input'];
  status?: InputMaybe<WritingQuestionStatus>;
  topic?: InputMaybe<SentenceTopic>;
};


export type QuerySlugAvailabilityArgs = {
  siteId: Scalars['ID']['input'];
  slug: Scalars['String']['input'];
};


export type QuerySpeakingBankArgs = {
  level?: InputMaybe<CefrLevel>;
  part?: InputMaybe<SpeakingPart>;
  siteId: Scalars['ID']['input'];
  status?: InputMaybe<WritingQuestionStatus>;
};


export type QuerySpeakingBankQuestionArgs = {
  id: Scalars['ID']['input'];
  siteId: Scalars['ID']['input'];
};


export type QuerySpeakingQuestionArgs = {
  id: Scalars['ID']['input'];
};


export type QuerySpeakingQuestionsArgs = {
  level: CefrLevel;
  part: SpeakingPart;
};


export type QueryVoiceCatalogArgs = {
  siteId: Scalars['ID']['input'];
};


export type QueryWritingBankArgs = {
  level?: InputMaybe<CefrLevel>;
  noHintsIn?: InputMaybe<Array<Scalars['String']['input']>>;
  noSamples?: InputMaybe<Scalars['Boolean']['input']>;
  siteId: Scalars['ID']['input'];
  status?: InputMaybe<WritingQuestionStatus>;
};


export type QueryWritingBankQuestionArgs = {
  id: Scalars['ID']['input'];
  siteId: Scalars['ID']['input'];
};


export type QueryWritingQuestionArgs = {
  id: Scalars['ID']['input'];
  language?: InputMaybe<Scalars['String']['input']>;
};


export type QueryWritingQuestionsArgs = {
  level: CefrLevel;
};

/** A question as the learner sees it. Answers are never part of it: they come back from gradePractice. */
export type Question = {
  id: Scalars['ID']['output'];
  points: Scalars['Int']['output'];
  position: Scalars['Int']['output'];
  type: QuestionType;
};

export type QuestionOption = {
  __typename?: 'QuestionOption';
  content: Scalars['String']['output'];
  id: Scalars['ID']['output'];
};

export type QuestionResult = {
  __typename?: 'QuestionResult';
  awardedPoints: Scalars['Int']['output'];
  correct: Scalars['Boolean']['output'];
  correctAnswer: CorrectAnswer;
  explanation?: Maybe<Scalars['String']['output']>;
  maxPoints: Scalars['Int']['output'];
  questionId: Scalars['ID']['output'];
};

/** A drafted question, answer key included, for an editor to check. Approving adds it to the draft's exercises. */
export type QuestionSuggestion = {
  __typename?: 'QuestionSuggestion';
  id: Scalars['ID']['output'];
  /** The question as editors write it (prompt, options, grading, explanation): the same shape as ExercisePayload. */
  question: Scalars['ExercisePayload']['output'];
  status: QuestionSuggestionStatus;
  type: QuestionType;
};

export type QuestionSuggestionStatus =
  | 'APPROVED'
  | 'PENDING'
  | 'REJECTED';

export type QuestionSuggestions = {
  __typename?: 'QuestionSuggestions';
  items: Array<QuestionSuggestion>;
  /** Same states as vocabulary suggestions. */
  state: VocabularySuggestionsState;
  /** False when the language model wasn't reachable (no questions can be drafted without it). */
  usedLanguageModel?: Maybe<Scalars['Boolean']['output']>;
};

export type QuestionType =
  | 'COMPLETION'
  | 'GAP_FILL'
  | 'MATCHING'
  | 'MULTIPLE_CHOICE'
  | 'SHORT_ANSWER'
  | 'SINGLE_CHOICE'
  | 'TRUE_FALSE_NOT_GIVEN'
  | 'YES_NO_NOT_GIVEN';

export type ReadingResource = Resource & {
  __typename?: 'ReadingResource';
  /** Approved sentence analyses, for Analysis Mode. */
  analysis: Array<PublicSentenceAnalysis>;
  /** Approved voice-overs, each with its voice tags and word timings. */
  audioTracks: Array<AudioTrack>;
  body: Scalars['RichText']['output'];
  cefrLevel?: Maybe<CefrLevel>;
  /** Approved chunk-by-chunk translations, every language. */
  chunkTranslations: Array<PublicChunkTranslation>;
  /** The files learners can download: the answer key only with questions, the vocabulary only with items. */
  downloads: Array<LessonDownload>;
  /** At about 200 words a minute. */
  estimatedReadingSeconds: Scalars['Int']['output'];
  examLabels: Array<ExamLabel>;
  exerciseSets: Array<ExerciseSet>;
  id: Scalars['ID']['output'];
  kind: ResourceKind;
  /** Approved lexical vocabulary, in sheet order. */
  lexicalItems: Array<PublicLexicalItem>;
  locale: Scalars['String']['output'];
  publishedAt: Scalars['DateTime']['output'];
  revisionNo: Scalars['Int']['output'];
  slug: Scalars['String']['output'];
  /** Conversation lessons: the names shown instead of HOST1/HOST2. */
  speakerNames?: Maybe<SpeakerNames>;
  summary?: Maybe<Scalars['String']['output']>;
  title: Scalars['String']['output'];
  topics: Array<Topic>;
  /** Approved sentence translations, every language. */
  translations: Array<PublicTranslation>;
  /** The word senses the text links to (its `lexical` marks), at the exact revisions it pinned. */
  vocabulary: Array<LexicalSense>;
  /** The same links as learners choose them: one item per word or structure, with key flags and sentences. */
  vocabularyItems: Array<VocabularyItem>;
  wordCount: Scalars['Int']['output'];
  /** The lesson's words with Quick dictionary cards. */
  words: Array<LessonWord>;
};

/** A published lesson or article, as learners see it. Always one exact, frozen revision. */
export type Resource = {
  body: Scalars['RichText']['output'];
  cefrLevel?: Maybe<CefrLevel>;
  examLabels: Array<ExamLabel>;
  exerciseSets: Array<ExerciseSet>;
  id: Scalars['ID']['output'];
  kind: ResourceKind;
  locale: Scalars['String']['output'];
  publishedAt: Scalars['DateTime']['output'];
  revisionNo: Scalars['Int']['output'];
  slug: Scalars['String']['output'];
  summary?: Maybe<Scalars['String']['output']>;
  title: Scalars['String']['output'];
  topics: Array<Topic>;
};

export type ResourceConnection = {
  __typename?: 'ResourceConnection';
  nodes: Array<Resource>;
  pageInfo: PageInfo;
};

export type ResourceFilter = {
  cefrLevel?: InputMaybe<CefrLevel>;
  kind?: InputMaybe<ResourceKind>;
  /** Defaults to the site's default locale. */
  locale?: InputMaybe<Scalars['String']['input']>;
  /** Full-text search in titles, summaries and text. */
  search?: InputMaybe<Scalars['String']['input']>;
  topicSlug?: InputMaybe<Scalars['String']['input']>;
};

export type ResourceKind =
  | 'ARTICLE'
  | 'LEXICAL_COLLECTION'
  | 'LISTENING'
  | 'READING';

export type Revision = {
  __typename?: 'Revision';
  /** Editorial: the draft's sentences with their analyses (Analysis Mode). */
  analysis: DraftAnalysis;
  /** Every voice-over of this revision, in any state. */
  audioTracks: Array<AudioTrack>;
  /** Where the AI writing of this draft stands: IDLE for lessons written by hand. */
  autoWrite: VocabularySuggestionsState;
  body: Scalars['RichText']['output'];
  cefrLevel?: Maybe<CefrLevel>;
  /** Editorial: which parts are finished. */
  checklist: LessonChecklist;
  /** Editorial: the draft's analysed sentences with their chunk translations in one language (vi for now). */
  chunkTranslations: DraftChunkTranslations;
  createdAt: Scalars['DateTime']['output'];
  /** The exercises, answer keys included, in the shape saveExerciseSets takes. Editors only. */
  exercises: Scalars['ExercisePayload']['output'];
  id: Scalars['ID']['output'];
  /** Editorial: the lesson's lexical vocabulary, in sheet order. */
  lexicalItems: Array<LexicalItem>;
  /** Editorial: the latest AI suggestion run for this draft. */
  lexicalSuggestions: LexicalSuggestions;
  /** Pass this back when you change the revision; a mismatch means someone else changed it first. */
  lockVersion: Scalars['Int']['output'];
  /** Editorial: the automatic translation and grammar (ADR 0032). */
  preparation: Preparation;
  publishedAt?: Maybe<Scalars['DateTime']['output']>;
  /** Editorial: questions drafted for this draft's current script. */
  questionSuggestions: QuestionSuggestions;
  revisionNo: Scalars['Int']['output'];
  speakerNames?: Maybe<SpeakerNames>;
  status: RevisionStatus;
  submittedAt?: Maybe<Scalars['DateTime']['output']>;
  summary?: Maybe<Scalars['String']['output']>;
  title: Scalars['String']['output'];
  topics: Array<Topic>;
  /** A reading's chosen translation languages (ADR 0034). */
  translationLocales: Array<Scalars['String']['output']>;
  /** Editorial: the draft's sentences in one language (vi, fr or de), with their translations. */
  translations: DraftTranslations;
  updatedAt: Scalars['DateTime']['output'];
  /** The linked word senses, as in the text. */
  vocabulary: Array<LexicalSense>;
  vocabularyItems: Array<VocabularyItem>;
  /** Editorial: suggested vocabulary for this draft's current text. */
  vocabularySuggestions: VocabularySuggestions;
};


export type RevisionChunkTranslationsArgs = {
  locale: Scalars['String']['input'];
};


export type RevisionTranslationsArgs = {
  locale: Scalars['String']['input'];
};

export type RevisionStatus =
  | 'DRAFT'
  | 'IN_REVIEW'
  | 'PUBLISHED'
  | 'SUPERSEDED';

export type SenseRevision = {
  __typename?: 'SenseRevision';
  cefrLevel?: Maybe<CefrLevel>;
  definition: Scalars['String']['output'];
  examples: Array<LexicalExample>;
  id: Scalars['ID']['output'];
  lockVersion: Scalars['Int']['output'];
  pronunciations: Array<Pronunciation>;
  publishedAt?: Maybe<Scalars['DateTime']['output']>;
  register?: Maybe<Scalars['String']['output']>;
  revisionNo: Scalars['Int']['output'];
  status: RevisionStatus;
  translations: Array<Translation>;
  usageNote?: Maybe<Scalars['String']['output']>;
};

export type SentenceAnalysis = {
  __typename?: 'SentenceAnalysis';
  /** Approved automatically as it came from the grammar tool (ADR 0032), not by an editor. */
  autoApproved: Scalars['Boolean']['output'];
  clauses: Array<SentenceClause>;
  id: Scalars['ID']['output'];
  parts: Array<SentencePart>;
  status: AnalysisStatus;
  /** The draft's parse looked doubtful: check it first. */
  unsure: Scalars['Boolean']['output'];
};

export type SentenceBankCount = {
  __typename?: 'SentenceBankCount';
  count: Scalars['Int']['output'];
  level: CefrLevel;
  status: WritingQuestionStatus;
  topic: SentenceTopic;
};

export type SentenceBankOverview = {
  __typename?: 'SentenceBankOverview';
  /** How many new drafts the latest job added (when it's done). */
  added?: Maybe<Scalars['Int']['output']>;
  counts: Array<SentenceBankCount>;
  /** Why the latest job failed, in words an admin can act on. */
  error?: Maybe<Scalars['String']['output']>;
  /** Up to 300 prompts matching the filter, newest first. */
  prompts: Array<SentenceBankPrompt>;
  /** When the local AI carries on, while the worker rests it to let the computer cool down (ADR 0028). */
  restingUntil?: Maybe<Scalars['DateTime']['output']>;
  /** The latest prompt-writing job on this site. */
  state: VocabularySuggestionsState;
};

export type SentenceBankPrompt = {
  __typename?: 'SentenceBankPrompt';
  /** The model answer learners see after checking, or when they ask. */
  answer: Scalars['String']['output'];
  createdAt: Scalars['DateTime']['output'];
  id: Scalars['ID']['output'];
  level: CefrLevel;
  /** Key words split by slashes, e.g. "Who / greet / new hires / Monday morning?" */
  prompt: Scalars['String']['output'];
  status: WritingQuestionStatus;
  topic: SentenceTopic;
};

/** A subordinate clause (code points into its block) and the part it plays in the clause around it, if any. */
export type SentenceClause = {
  __typename?: 'SentenceClause';
  end: Scalars['Int']['output'];
  kind: ClauseKind;
  role?: Maybe<SentenceRole>;
  start: Scalars['Int']['output'];
};

export type SentenceClauseInput = {
  end: Scalars['Int']['input'];
  kind: ClauseKind;
  role?: InputMaybe<SentenceRole>;
  start: Scalars['Int']['input'];
};

/** A part of a sentence (code points into its block). */
export type SentencePart = {
  __typename?: 'SentencePart';
  end: Scalars['Int']['output'];
  role: SentenceRole;
  start: Scalars['Int']['output'];
};

export type SentencePartInput = {
  end: Scalars['Int']['input'];
  role: SentenceRole;
  start: Scalars['Int']['input'];
};

/** Key words split by slashes to build one full sentence from, and one correct way to write it. */
export type SentencePrompt = {
  __typename?: 'SentencePrompt';
  /** A model answer (other correct sentences count too). Written for this set and never stored. */
  answer: Scalars['String']['output'];
  /** The bank prompt's id (ADR 0048); null for one the AI wrote live because the bank had none. */
  id?: Maybe<Scalars['ID']['output']>;
  /** e.g. "Who / greet / new hires / Monday morning?" */
  prompt: Scalars['String']['output'];
};

export type SentenceRole =
  /** Adverbial: when, where, how or why. */
  | 'A'
  /** Complement: describes the subject or the object. */
  | 'C'
  /** Object: who or what receives the action. */
  | 'O'
  /** Subject: who or what does the action. */
  | 'S'
  /** Verb: the action or state, with its helpers. */
  | 'V';

/** Build a sentence (ADR 0047): what the prompts are about. */
export type SentenceTopic =
  | 'DAILY_LIFE'
  | 'FOOD'
  | 'HEALTH'
  | 'SHOPPING'
  | 'STUDY'
  | 'TRAVEL'
  | 'WORK';

export type SentenceTranslation = {
  __typename?: 'SentenceTranslation';
  /** Approved automatically as it came from the local language model (ADR 0032), not by an editor. */
  autoApproved: Scalars['Boolean']['output'];
  /** Each analysed chunk's piece of this translation (ADR 0022), drafted by the local language model. */
  chunkLinks: Array<ChunkLink>;
  id: Scalars['ID']['output'];
  status: TranslationStatus;
  text: Scalars['String']['output'];
};

export type ShortAnswerQuestion = Question & {
  __typename?: 'ShortAnswerQuestion';
  id: Scalars['ID']['output'];
  points: Scalars['Int']['output'];
  position: Scalars['Int']['output'];
  question: Scalars['String']['output'];
  type: QuestionType;
  wordLimit: Scalars['Int']['output'];
};

export type SingleChoiceQuestion = Question & {
  __typename?: 'SingleChoiceQuestion';
  id: Scalars['ID']['output'];
  options: Array<QuestionOption>;
  points: Scalars['Int']['output'];
  position: Scalars['Int']['output'];
  stem: Scalars['String']['output'];
  type: QuestionType;
};

export type Site = {
  __typename?: 'Site';
  defaultLocale: Scalars['String']['output'];
  domain: Scalars['String']['output'];
  id: Scalars['ID']['output'];
  name: Scalars['String']['output'];
};

export type SiteRole =
  | 'ADMIN'
  | 'EDITOR'
  | 'OWNER'
  | 'REVIEWER'
  | 'VIEWER';

export type SlugAvailability = {
  __typename?: 'SlugAvailability';
  available: Scalars['Boolean']['output'];
  /** A free address like the one asked for: the same one when it's free. */
  suggestion: Scalars['String']['output'];
};

/** Host names learners see instead of HOST1 and HOST2. */
export type SpeakerNames = {
  __typename?: 'SpeakerNames';
  host1?: Maybe<Scalars['String']['output']>;
  host2?: Maybe<Scalars['String']['output']>;
};

export type SpeakerNamesInput = {
  host1?: InputMaybe<Scalars['String']['input']>;
  host2?: InputMaybe<Scalars['String']['input']>;
};

/** One change the AI made to a learner's own words. */
export type SpeakingAnswerFix = {
  __typename?: 'SpeakingAnswerFix';
  from: Scalars['String']['output'];
  to: Scalars['String']['output'];
  why: Scalars['String']['output'];
};

/** Which of a set's two sample answers. */
export type SpeakingAnswerKind =
  | 'ACADEMIC'
  | 'NATURAL';

/** What to do once a question is approved, chosen when it was made. */
export type SpeakingBankAuto = {
  __typename?: 'SpeakingBankAuto';
  /** True: the sample answers go live without an admin's check. */
  approve: Scalars['Boolean']['output'];
  /** Make its sample answers. */
  samples: Scalars['Boolean']['output'];
};

export type SpeakingBankAutoInput = {
  approve: Scalars['Boolean']['input'];
  samples: Scalars['Boolean']['input'];
};

export type SpeakingBankCount = {
  __typename?: 'SpeakingBankCount';
  count: Scalars['Int']['output'];
  level: CefrLevel;
  part: SpeakingPart;
  status: WritingQuestionStatus;
};

export type SpeakingBankOverview = {
  __typename?: 'SpeakingBankOverview';
  counts: Array<SpeakingBankCount>;
  /** Why the latest job failed, in words an admin can act on. */
  error?: Maybe<Scalars['String']['output']>;
  questions: Array<SpeakingBankQuestion>;
  /** When the local AI carries on, while the worker rests it to let the computer cool down (ADR 0028). */
  restingUntil?: Maybe<Scalars['DateTime']['output']>;
  /** The latest question-making job on this site. */
  state: VocabularySuggestionsState;
  /** The latest question-making task, step by step (null if none yet). */
  task?: Maybe<SpeakingTask>;
};

/** A speaking question, as admins see it. */
export type SpeakingBankQuestion = {
  __typename?: 'SpeakingBankQuestion';
  auto?: Maybe<SpeakingBankAuto>;
  createdAt: Scalars['DateTime']['output'];
  /** Hints for learners (null if none). */
  hints?: Maybe<SpeakingHints>;
  id: Scalars['ID']['output'];
  level: CefrLevel;
  part: SpeakingPart;
  /** A part 2 card's prompts, in order (empty for parts 1 and 3). */
  prompts: Array<Scalars['String']['output']>;
  /** Up to three sets of sample answers, each a different way of answering (natural and academic). */
  samples?: Maybe<Array<WritingSamples>>;
  /** The latest job making its sample answers. */
  samplesState: VocabularySuggestionsState;
  samplesStatus?: Maybe<WritingBankStatus>;
  /** The latest sample-answer task, step by step (null if none yet). */
  samplesTask?: Maybe<SpeakingTask>;
  status: WritingQuestionStatus;
  text: Scalars['String']['output'];
  topic?: Maybe<Scalars['String']['output']>;
  translateState: VocabularySuggestionsState;
  translateTask?: Maybe<SpeakingTask>;
  /** The sample answers in other languages, and the latest job translating them. */
  translations: Array<SpeakingTranslation>;
  /** The sample answers read aloud, and the latest job making them. */
  voice?: Maybe<SpeakingVoice>;
  voiceState: VocabularySuggestionsState;
  voiceTask?: Maybe<SpeakingTask>;
};

/** An English line and its translation (Vietnamese in the packs), e.g. a useful phrase. */
export type SpeakingHintLine = {
  __typename?: 'SpeakingHintLine';
  text: Scalars['String']['output'];
  translation?: Maybe<Scalars['String']['output']>;
};

export type SpeakingHintLineInput = {
  text: Scalars['String']['input'];
  translation?: InputMaybe<Scalars['String']['input']>;
};

/** A sentence structure worth using: the pattern, an example sentence and the example's translation. */
export type SpeakingHintStructure = {
  __typename?: 'SpeakingHintStructure';
  example?: Maybe<Scalars['String']['output']>;
  pattern: Scalars['String']['output'];
  translation?: Maybe<Scalars['String']['output']>;
};

export type SpeakingHintStructureInput = {
  example?: InputMaybe<Scalars['String']['input']>;
  pattern: Scalars['String']['input'];
  translation?: InputMaybe<Scalars['String']['input']>;
};

/** Help for a learner before they answer, written by an admin (e.g. from an uploaded question pack). */
export type SpeakingHints = {
  __typename?: 'SpeakingHints';
  /** Ideas to think about. */
  ideas: Array<Scalars['String']['output']>;
  /** A way to start the answer. */
  start?: Maybe<SpeakingHintLine>;
  /** Impressive sentence structures. */
  structures: Array<SpeakingHintStructure>;
  /** Useful words and phrases. */
  words: Array<SpeakingHintLine>;
};

export type SpeakingHintsInput = {
  ideas: Array<Scalars['String']['input']>;
  start?: InputMaybe<SpeakingHintLineInput>;
  structures: Array<SpeakingHintStructureInput>;
  words: Array<SpeakingHintLineInput>;
};

/** One question of an uploaded pack, with its hints and its sets of sample answers. */
export type SpeakingImportQuestionInput = {
  hints?: InputMaybe<SpeakingHintsInput>;
  /** A part 2 card's prompts. */
  prompts?: InputMaybe<Array<Scalars['String']['input']>>;
  /** Up to three sets of sample answers. */
  samples: Array<WritingSamplesInput>;
  text: Scalars['String']['input'];
};

/** What an upload added. */
export type SpeakingImportResult = {
  __typename?: 'SpeakingImportResult';
  added: Scalars['Int']['output'];
  /** Questions left out because the bank already has them (at that level and part), or they name an exam. */
  skipped: Array<Scalars['String']['output']>;
};

/** The bank's three kinds of question. */
export type SpeakingPart =
  /** Short everyday questions about the learner. */
  | 'PART_1'
  /** A 'talk about…' card with a few prompts, for a longer answer. */
  | 'PART_2'
  /** A discussion: wider, more abstract questions. */
  | 'PART_3';

/** The latest speaking task of a kind, for admins watching it. */
export type SpeakingTask = {
  __typename?: 'SpeakingTask';
  /** How many jobs are ahead of it in the queue (WAITING only). */
  ahead: Scalars['Int']['output'];
  attempt: Scalars['Int']['output'];
  /** Steps done so far (answers translated, sets written…) of `total`. */
  done: Scalars['Int']['output'];
  /** Why it failed (FAILED or RETRYING). */
  error?: Maybe<Scalars['String']['output']>;
  /** When it finished or failed. */
  finishedAt?: Maybe<Scalars['DateTime']['output']>;
  maxAttempts: Scalars['Int']['output'];
  phase: SpeakingTaskPhase;
  /** When it was asked for. */
  queuedAt: Scalars['DateTime']['output'];
  /** When a worker started it (its latest attempt). */
  startedAt?: Maybe<Scalars['DateTime']['output']>;
  total: Scalars['Int']['output'];
};

/** Where a speaking task (making questions, sample answers, a voice or translations) has got to. */
export type SpeakingTaskPhase =
  | 'DONE'
  | 'FAILED'
  /** It failed once and will be tried again shortly. */
  | 'RETRYING'
  /** Queued behind other work (`ahead` jobs), or waiting while the local AI rests. */
  | 'WAITING'
  | 'WORKING';

/** A sample answer in another language. */
export type SpeakingTranslation = {
  __typename?: 'SpeakingTranslation';
  kind: SpeakingAnswerKind;
  /** vi, fr or de. */
  locale: Scalars['String']['output'];
  /** Which set (0, 1 or 2) and which answer. */
  set: Scalars['Int']['output'];
  /** The answer was edited after it was translated: translate it again. */
  stale: Scalars['Boolean']['output'];
  text: Scalars['String']['output'];
};

/** The voice that read a question's sample answers, and its files. */
export type SpeakingVoice = {
  __typename?: 'SpeakingVoice';
  files: Array<SpeakingVoiceFile>;
  /** Shown to learners, e.g. "Woman · UK". */
  label: Scalars['String']['output'];
  voiceId: Scalars['ID']['output'];
  voiceName: Scalars['String']['output'];
};

/** One sample answer read aloud. */
export type SpeakingVoiceFile = {
  __typename?: 'SpeakingVoiceFile';
  durationMs: Scalars['Int']['output'];
  kind: SpeakingAnswerKind;
  /** Which set (0, 1 or 2) and which answer. */
  set: Scalars['Int']['output'];
  /** The answer was edited after it was read: make the voice again. */
  stale: Scalars['Boolean']['output'];
  /** Where to play it: admins get a short-lived link, learners a lasting one. */
  url: Scalars['String']['output'];
};

export type TextAnswer = {
  __typename?: 'TextAnswer';
  /** The first accepted answer. */
  text: Scalars['String']['output'];
};

/** Where a vocabulary item appears in a text: a span of one block, and the sentence around it. */
export type TextOccurrence = {
  __typename?: 'TextOccurrence';
  blockId: Scalars['String']['output'];
  end: Scalars['Int']['output'];
  sentence: Scalars['String']['output'];
  /** Unicode code-point offsets into the block's text. */
  start: Scalars['Int']['output'];
  text: Scalars['String']['output'];
};

export type TextSegment = {
  __typename?: 'TextSegment';
  text: Scalars['String']['output'];
};

export type Topic = {
  __typename?: 'Topic';
  description?: Maybe<Scalars['String']['output']>;
  id: Scalars['ID']['output'];
  name: Scalars['String']['output'];
  slug: Scalars['String']['output'];
};

/** A host's voice in a conversation voice-over. */
export type TrackSpeaker = {
  __typename?: 'TrackSpeaker';
  host: Scalars['Int']['output'];
  voiceId: Scalars['ID']['output'];
  voiceName: Scalars['String']['output'];
};

/** A word, phrase or sentence with its translation. */
export type TranslatedText = {
  __typename?: 'TranslatedText';
  text: Scalars['String']['output'];
  translation: Scalars['String']['output'];
};

export type TranslatedTextInput = {
  text: Scalars['String']['input'];
  translation: Scalars['String']['input'];
};

/** The meaning in another language. */
export type Translation = {
  __typename?: 'Translation';
  /** BCP 47 language, e.g. vi or pt-BR. */
  locale: Scalars['String']['output'];
  text: Scalars['String']['output'];
};

export type TranslationApproval = {
  id: Scalars['ID']['input'];
  /** The text to keep: the drafted one, or the editor's edit. */
  text: Scalars['String']['input'];
};

export type TranslationInput = {
  locale: Scalars['String']['input'];
  text: Scalars['String']['input'];
};

/** One sentence of a draft's script (code-point offsets into its block), with its translation if it has one. */
export type TranslationSentence = {
  __typename?: 'TranslationSentence';
  blockId: Scalars['String']['output'];
  end: Scalars['Int']['output'];
  source: Scalars['String']['output'];
  start: Scalars['Int']['output'];
  translation?: Maybe<SentenceTranslation>;
};

export type TranslationStatus =
  /** Checked by an editor: learners see it once the lesson is published. */
  | 'APPROVED'
  /** Made by the local language model, waiting for an editor. */
  | 'DRAFT';

export type TrueFalseNotGivenQuestion = Question & {
  __typename?: 'TrueFalseNotGivenQuestion';
  id: Scalars['ID']['output'];
  points: Scalars['Int']['output'];
  position: Scalars['Int']['output'];
  statement: Scalars['String']['output'];
  type: QuestionType;
};

export type UpdateDraftInput = {
  body?: InputMaybe<Scalars['RichText']['input']>;
  cefrLevel?: InputMaybe<CefrLevel>;
  localizationId: Scalars['ID']['input'];
  lockVersion: Scalars['Int']['input'];
  /** Set to replace the host names; null fields clear a name. */
  speakerNames?: InputMaybe<SpeakerNamesInput>;
  summary?: InputMaybe<Scalars['String']['input']>;
  title?: InputMaybe<Scalars['String']['input']>;
  /** Replaces the draft's topics. */
  topicSlugs?: InputMaybe<Array<Scalars['String']['input']>>;
  /** Replaces a reading's translation languages (vi, fr, de; ADR 0034). */
  translationLocales?: InputMaybe<Array<Scalars['String']['input']>>;
};

/** The signed-in editor. Learners have no accounts until a later phase. */
export type Viewer = {
  __typename?: 'Viewer';
  email: Scalars['String']['output'];
  id: Scalars['ID']['output'];
  memberships: Array<Membership>;
  name?: Maybe<Scalars['String']['output']>;
};

/**
 * A word or structure a text links to, as learners choose it: the exact sense revision the text pinned, whether the
 * editor marked it a key word, and every place it appears (a split pattern has several).
 */
export type VocabularyItem = {
  __typename?: 'VocabularyItem';
  isKey: Scalars['Boolean']['output'];
  occurrences: Array<TextOccurrence>;
  sense: LexicalSense;
};

export type VocabularySuggestion = {
  __typename?: 'VocabularySuggestion';
  cefrLevel?: Maybe<CefrLevel>;
  /** A draft meaning from the language model, to check; null when none was made. */
  definition?: Maybe<Scalars['String']['output']>;
  /** The base form for the word bank: give up, a piece of cake, like + verb-ing. */
  displayForm: Scalars['String']['output'];
  id: Scalars['ID']['output'];
  /** Already in the word bank (published), so approving only links it. */
  inWordBank: Scalars['Boolean']['output'];
  kind: LexicalEntryKind;
  partOfSpeech: Scalars['String']['output'];
  sentence: Scalars['String']['output'];
  /** nlp (word frequency) or ai (the language model). */
  source: Scalars['String']['output'];
  status: VocabularySuggestionStatus;
  /** As it appears in the script. */
  surfaceText: Scalars['String']['output'];
};

export type VocabularySuggestionStatus =
  | 'APPROVED'
  | 'PENDING'
  | 'REJECTED';

export type VocabularySuggestions = {
  __typename?: 'VocabularySuggestions';
  items: Array<VocabularySuggestion>;
  state: VocabularySuggestionsState;
  /** False when the language model wasn't reachable (only word-frequency suggestions); null before the first run. */
  usedLanguageModel?: Maybe<Scalars['Boolean']['output']>;
};

export type VocabularySuggestionsState =
  | 'DONE'
  /** The worker couldn't finish; ask again. */
  | 'FAILED'
  /** Nothing asked yet for this script (the Suggest button starts it). */
  | 'IDLE'
  /** The worker is looking (with the local language model this can take a few minutes). */
  | 'WORKING';

export type Voice = {
  __typename?: 'Voice';
  accent: VoiceAccent;
  gender: VoiceGender;
  id: Scalars['ID']['output'];
  name: Scalars['String']['output'];
  previewUrl?: Maybe<Scalars['String']['output']>;
};

export type VoiceAccent =
  | 'UK'
  | 'US';

export type VoiceCatalog = {
  __typename?: 'VoiceCatalog';
  charactersLimit?: Maybe<Scalars['Int']['output']>;
  charactersUsed?: Maybe<Scalars['Int']['output']>;
  /** elevenlabs, or fake when no key is set. */
  provider: Scalars['String']['output'];
  voices: Array<Voice>;
};

export type VoiceGender =
  | 'FEMALE'
  | 'MALE';

export type VoiceoverMode =
  /** Each HOST1/HOST2 turn is read by its host's voice, like a podcast. */
  | 'CONVERSATION'
  /** One voice reads the whole text. */
  | 'SINGLE';

/** What adding the word bank did. */
export type WordBankAdded = {
  __typename?: 'WordBankAdded';
  added: Scalars['Int']['output'];
  /** List words Wiktionary doesn't have. */
  skipped: Array<Scalars['String']['output']>;
  /** Words already in the dictionary that are now marked as word bank words. */
  updated: Scalars['Int']['output'];
};

/** A word's details (ADR 0044): the words come from Wiktionary; the local AI chose them and wrote the examples. */
export type WordDetails = {
  __typename?: 'WordDetails';
  family: Array<WordFamilyMember>;
  meanings: Array<WordMeaning>;
  synonyms: Array<WordSynonym>;
};

/** An example sentence, with where the word it shows is (code points; end exclusive). */
export type WordExample = {
  __typename?: 'WordExample';
  end: Scalars['Int']['output'];
  start: Scalars['Int']['output'];
  text: Scalars['String']['output'];
};

/** A word of the same family in another part of speech (decide → decision, decisive). */
export type WordFamilyMember = {
  __typename?: 'WordFamilyMember';
  example: WordExample;
  pos: Scalars['String']['output'];
  word: Scalars['String']['output'];
};

export type WordMeaning = {
  __typename?: 'WordMeaning';
  definition: Scalars['String']['output'];
  example: WordExample;
};

/** A synonym; its example is the first meaning's sentence with the synonym in the word's place. */
export type WordSynonym = {
  __typename?: 'WordSynonym';
  example: WordExample;
  word: Scalars['String']['output'];
};

/** When a word is spoken in a track: its block, code-point offsets in that block's text, and milliseconds. */
export type WordTiming = {
  __typename?: 'WordTiming';
  blockId: Scalars['String']['output'];
  end: Scalars['Int']['output'];
  endMs: Scalars['Int']['output'];
  start: Scalars['Int']['output'];
  startMs: Scalars['Int']['output'];
};

/** What to make automatically once a question is approved, chosen when it was made. */
export type WritingBankAuto = {
  __typename?: 'WritingBankAuto';
  /** True: they go live without an admin's check. */
  approve: Scalars['Boolean']['output'];
  /** Hints in these languages (vi, fr, de). */
  hintLocales: Array<Scalars['String']['output']>;
  samples: Scalars['Boolean']['output'];
};

export type WritingBankAutoInput = {
  approve: Scalars['Boolean']['input'];
  hintLocales: Array<Scalars['String']['input']>;
  samples: Scalars['Boolean']['input'];
};

export type WritingBankCount = {
  __typename?: 'WritingBankCount';
  count: Scalars['Int']['output'];
  level: CefrLevel;
  status: WritingQuestionStatus;
};

/** A bank question's hints in one language, and the latest job making them. */
export type WritingBankHints = {
  __typename?: 'WritingBankHints';
  hints?: Maybe<WritingHints>;
  locale: Scalars['String']['output'];
  state: VocabularySuggestionsState;
  status?: Maybe<WritingBankStatus>;
};

/** A bank question in a list: just enough to choose and to see what it still needs. */
export type WritingBankItem = {
  __typename?: 'WritingBankItem';
  auto?: Maybe<WritingBankAuto>;
  createdAt: Scalars['DateTime']['output'];
  /** The languages with drafted hints waiting for a check. */
  draftHintLocales: Array<Scalars['String']['output']>;
  /** The languages with approved hints. */
  hintLocales: Array<Scalars['String']['output']>;
  id: Scalars['ID']['output'];
  level: CefrLevel;
  samplesStatus?: Maybe<WritingBankStatus>;
  similarTo?: Maybe<WritingSimilarQuestion>;
  status: WritingQuestionStatus;
  text: Scalars['String']['output'];
  topic?: Maybe<Scalars['String']['output']>;
  /** True while hints or sample answers are being made for it. */
  working: Scalars['Boolean']['output'];
};

export type WritingBankMissing = {
  __typename?: 'WritingBankMissing';
  de: Scalars['Int']['output'];
  fr: Scalars['Int']['output'];
  samples: Scalars['Int']['output'];
  vi: Scalars['Int']['output'];
};

export type WritingBankOverview = {
  __typename?: 'WritingBankOverview';
  counts: Array<WritingBankCount>;
  /** Why the latest job failed, in words an admin can act on. */
  error?: Maybe<Scalars['String']['output']>;
  /** How many approved questions (at the level asked, or all) are missing hints in each language, or sample answers. */
  missing: WritingBankMissing;
  questions: Array<WritingBankItem>;
  /** When the local AI carries on, while the worker rests it to let the computer cool down (ADR 0028). */
  restingUntil?: Maybe<Scalars['DateTime']['output']>;
  /** The latest question-making job on this site. */
  state: VocabularySuggestionsState;
};

export type WritingBankQuestion = {
  __typename?: 'WritingBankQuestion';
  auto?: Maybe<WritingBankAuto>;
  createdAt: Scalars['DateTime']['output'];
  /** vi, fr and de, always in that order. */
  hints: Array<WritingBankHints>;
  id: Scalars['ID']['output'];
  level: CefrLevel;
  /** When the local AI carries on, while the worker rests it to let the computer cool down (ADR 0028). */
  restingUntil?: Maybe<Scalars['DateTime']['output']>;
  samples?: Maybe<WritingSamples>;
  samplesState: VocabularySuggestionsState;
  samplesStatus?: Maybe<WritingBankStatus>;
  similarTo?: Maybe<WritingSimilarQuestion>;
  status: WritingQuestionStatus;
  text: Scalars['String']['output'];
  topic?: Maybe<Scalars['String']['output']>;
};

export type WritingBankStatus =
  /** Checked by an admin: learners get it. */
  | 'APPROVED'
  /** Made by the local language model, waiting for an admin. */
  | 'DRAFT';

/** One action on many bank questions at once. */
export type WritingBatchAction =
  | 'APPROVE'
  /** Drafted hints (in the languages given, or all) that pass the checks. */
  | 'APPROVE_HINTS'
  /** Drafted sample answers that pass the checks. */
  | 'APPROVE_SAMPLES'
  | 'ARCHIVE'
  /** Drafts and archived questions only (archive an approved one first). */
  | 'DELETE'
  /** Back to the drafts. */
  | 'DRAFT'
  /** Hints in the languages given, for approved questions that have none in them; approved as they arrive. */
  | 'MAKE_HINTS'
  /** Sample answers, for approved questions that have none; approved as they arrive. */
  | 'MAKE_SAMPLES';

export type WritingBatchResult = {
  __typename?: 'WritingBatchResult';
  changed: Scalars['Int']['output'];
  /** Chosen questions it didn't apply to (or that weren't found). */
  skipped: Scalars['Int']['output'];
};

/** What kind of mistake an issue is. */
export type WritingCategory =
  | 'GRAMMAR'
  | 'PUNCTUATION'
  | 'SPELLING'
  | 'WORD_CHOICE';

/** One paragraph (or a whole text) marked: its mistakes on the learner's words. */
export type WritingCorrection = {
  __typename?: 'WritingCorrection';
  /** The text with only its mistakes fixed. */
  corrected: Scalars['String']['output'];
  isCorrect: Scalars['Boolean']['output'];
  issues: Array<WritingIssue>;
  /** The text as checked (spaces tidied); issue positions point into it. */
  original: Scalars['String']['output'];
};

/** Help for a learner with no ideas: never an answer, just a way in. */
export type WritingHints = {
  __typename?: 'WritingHints';
  /** Three short questions to ask yourself, to find what to say. */
  ideas: Array<Scalars['String']['output']>;
  /** The first few words of an answer, ending with "...", translated. */
  starter: TranslatedText;
  /** Sentence structures that suit the question. */
  structures: Array<WritingStructure>;
  /** Useful words and phrases, a little above the level, translated. */
  words: Array<TranslatedText>;
};

export type WritingHintsInput = {
  ideas: Array<Scalars['String']['input']>;
  starter: TranslatedTextInput;
  structures: Array<WritingStructureInput>;
  words: Array<TranslatedTextInput>;
};

/** One mistake in the learner's text. start and end count Unicode code points (end exclusive); a missing word has start == end, where it should go. */
export type WritingIssue = {
  __typename?: 'WritingIssue';
  category: WritingCategory;
  end: Scalars['Int']['output'];
  explanation: Scalars['String']['output'];
  fixEnd?: Maybe<Scalars['Int']['output']>;
  /** Where the fix sits in the corrected text (code points; start == end when words were taken out). Null for a word to check. */
  fixStart?: Maybe<Scalars['Int']['output']>;
  /** The kind of mistake in a learner's words, e.g. "Verb tense" or "Missing article". */
  label: Scalars['String']['output'];
  /** The learner's words (empty for a missing word). */
  original: Scalars['String']['output'];
  start: Scalars['Int']['output'];
  /** What to write instead (empty: take the words away, or no sure fix for a spelling). */
  suggestion: Scalars['String']['output'];
};

export type WritingQuestionStatus =
  /** Learners get it. */
  | 'APPROVED'
  /** Put away: learners don't get it. */
  | 'ARCHIVED'
  /** Made by the local language model, waiting for an admin. */
  | 'DRAFT';

export type WritingRelevance = {
  __typename?: 'WritingRelevance';
  /** What the learner did well, and what to add or change to answer better. */
  feedback: Scalars['String']['output'];
  verdict: AnswerVerdict;
};

/** The teacher's view of the whole text. */
export type WritingReview = {
  __typename?: 'WritingReview';
  /** A few words at the bottom: one thing done well, one to work on (may be empty). */
  comment: Scalars['String']['output'];
  /** Whether the answer answers the question (null for free writing). */
  relevance?: Maybe<WritingRelevance>;
};

/** A better way to say it, and what makes it so. */
export type WritingRewrite = {
  __typename?: 'WritingRewrite';
  note: Scalars['String']['output'];
  text: Scalars['String']['output'];
};

/** A paragraph said two better ways. */
export type WritingRewrites = {
  __typename?: 'WritingRewrites';
  /** The same ideas in formal, academic English. */
  academic: WritingRewrite;
  /** How a native speaker would say it in everyday English. */
  natural: WritingRewrite;
};

/** A model answer, and what makes it natural or academic. */
export type WritingSample = {
  __typename?: 'WritingSample';
  note: Scalars['String']['output'];
  text: Scalars['String']['output'];
};

export type WritingSampleInput = {
  note: Scalars['String']['input'];
  text: Scalars['String']['input'];
};

export type WritingSamples = {
  __typename?: 'WritingSamples';
  academic: WritingSample;
  natural: WritingSample;
};

export type WritingSamplesInput = {
  academic: WritingSampleInput;
  natural: WritingSampleInput;
};

/** The question already in the level that a new one looks like (a rewording), for the admin to judge. */
export type WritingSimilarQuestion = {
  __typename?: 'WritingSimilarQuestion';
  id: Scalars['ID']['output'];
  /** How close, from 0 to 1. */
  similarity: Scalars['Float']['output'];
  status: WritingQuestionStatus;
  text: Scalars['String']['output'];
};

/** An impressive sentence structure, with an example for the question and the example's translation. */
export type WritingStructure = {
  __typename?: 'WritingStructure';
  example: Scalars['String']['output'];
  /** The pattern, with "..." for the learner's words. */
  pattern: Scalars['String']['output'];
  translation: Scalars['String']['output'];
};

export type WritingStructureInput = {
  example: Scalars['String']['input'];
  pattern: Scalars['String']['input'];
  translation: Scalars['String']['input'];
};

/** Do the statements agree with the views of the writer? */
export type YesNoNotGivenQuestion = Question & {
  __typename?: 'YesNoNotGivenQuestion';
  id: Scalars['ID']['output'];
  points: Scalars['Int']['output'];
  position: Scalars['Int']['output'];
  statement: Scalars['String']['output'];
  type: QuestionType;
};



export type ResolverTypeWrapper<T> = Promise<T> | T;


export type ResolverWithResolve<TResult, TParent, TContext, TArgs> = {
  resolve: ResolverFn<TResult, TParent, TContext, TArgs>;
};
export type Resolver<TResult, TParent = Record<PropertyKey, never>, TContext = Record<PropertyKey, never>, TArgs = Record<PropertyKey, never>> = ResolverFn<TResult, TParent, TContext, TArgs> | ResolverWithResolve<TResult, TParent, TContext, TArgs>;

export type ResolverFn<TResult, TParent, TContext, TArgs> = (
  parent: TParent,
  args: TArgs,
  context: TContext,
  info: GraphQLResolveInfo
) => Promise<TResult> | TResult;

export type SubscriptionSubscribeFn<TResult, TParent, TContext, TArgs> = (
  parent: TParent,
  args: TArgs,
  context: TContext,
  info: GraphQLResolveInfo
) => AsyncIterable<TResult> | Promise<AsyncIterable<TResult>>;

export type SubscriptionResolveFn<TResult, TParent, TContext, TArgs> = (
  parent: TParent,
  args: TArgs,
  context: TContext,
  info: GraphQLResolveInfo
) => TResult | Promise<TResult>;

export interface SubscriptionSubscriberObject<TResult, TKey extends string, TParent, TContext, TArgs> {
  subscribe: SubscriptionSubscribeFn<{ [key in TKey]: TResult }, TParent, TContext, TArgs>;
  resolve?: SubscriptionResolveFn<TResult, { [key in TKey]: TResult }, TContext, TArgs>;
}

export interface SubscriptionResolverObject<TResult, TParent, TContext, TArgs> {
  subscribe: SubscriptionSubscribeFn<any, TParent, TContext, TArgs>;
  resolve: SubscriptionResolveFn<TResult, any, TContext, TArgs>;
}

export type SubscriptionObject<TResult, TKey extends string, TParent, TContext, TArgs> =
  | SubscriptionSubscriberObject<TResult, TKey, TParent, TContext, TArgs>
  | SubscriptionResolverObject<TResult, TParent, TContext, TArgs>;

export type SubscriptionResolver<TResult, TKey extends string, TParent = Record<PropertyKey, never>, TContext = Record<PropertyKey, never>, TArgs = Record<PropertyKey, never>> =
  | ((...args: any[]) => SubscriptionObject<TResult, TKey, TParent, TContext, TArgs>)
  | SubscriptionObject<TResult, TKey, TParent, TContext, TArgs>;

export type TypeResolveFn<TTypes, TParent = Record<PropertyKey, never>, TContext = Record<PropertyKey, never>> = (
  parent: TParent,
  context: TContext,
  info: GraphQLResolveInfo
) => Maybe<TTypes> | Promise<Maybe<TTypes>>;

export type IsTypeOfResolverFn<T = Record<PropertyKey, never>, TContext = Record<PropertyKey, never>> = (obj: T, context: TContext, info: GraphQLResolveInfo) => boolean | Promise<boolean>;

export type NextResolverFn<T> = () => Promise<T>;

export type DirectiveResolverFn<TResult = Record<PropertyKey, never>, TParent = Record<PropertyKey, never>, TContext = Record<PropertyKey, never>, TArgs = Record<PropertyKey, never>> = (
  next: NextResolverFn<TResult>,
  parent: TParent,
  args: TArgs,
  context: TContext,
  info: GraphQLResolveInfo
) => TResult | Promise<TResult>;



/** Mapping of union types */
export type ResolversUnionTypes<_RefType extends Record<string, unknown>> = {
  CorrectAnswer:
    | ( ChoiceAnswer )
    | ( ChoicesAnswer )
    | ( GapsAnswer )
    | ( JudgementAnswer )
    | ( MatchesAnswer )
    | ( TextAnswer )
  ;
  GapFillSegment:
    | ( GapSegment )
    | ( TextSegment )
  ;
};

/** Mapping of interface types */
export type ResolversInterfaceTypes<_RefType extends Record<string, unknown>> = {
  LexicalItemContent:
    | ( LexicalItem )
    | ( PublicLexicalItem )
  ;
  Question:
    | ( QuestionModel )
    | ( QuestionModel )
    | ( QuestionModel )
    | ( QuestionModel )
    | ( QuestionModel )
    | ( QuestionModel )
    | ( QuestionModel )
    | ( QuestionModel )
  ;
  Resource:
    | ( PublishedResourceModel )
    | ( PublishedResourceModel )
    | ( PublishedResourceModel )
    | ( PublishedResourceModel )
  ;
};

/** Mapping between all available schema types and the resolvers types */
export type ResolversTypes = {
  AnalysisApproval: AnalysisApproval;
  AnalysisSentence: ResolverTypeWrapper<AnalysisSentence>;
  AnalysisStatus: AnalysisStatus;
  AnswerVerdict: AnswerVerdict;
  ArticleResource: ResolverTypeWrapper<PublishedResourceModel>;
  AudioTrack: ResolverTypeWrapper<AudioTrackModel>;
  AudioTrackStatus: AudioTrackStatus;
  AutoLessonInput: AutoLessonInput;
  Boolean: ResolverTypeWrapper<Scalars['Boolean']['output']>;
  BuiltSentenceCheck: ResolverTypeWrapper<BuiltSentenceCheck>;
  BuiltSpeakingAnswer: ResolverTypeWrapper<BuiltSpeakingAnswer>;
  CefrLevel: CefrLevel;
  ChatCorrection: ResolverTypeWrapper<ChatCorrection>;
  ChatMessageInput: ChatMessageInput;
  ChatRole: ChatRole;
  ChatTopic: ChatTopic;
  ChatTurn: ResolverTypeWrapper<ChatTurn>;
  ChoiceAnswer: ResolverTypeWrapper<ChoiceAnswer>;
  ChoicesAnswer: ResolverTypeWrapper<ChoicesAnswer>;
  ChunkLink: ResolverTypeWrapper<ChunkLink>;
  ChunkPiece: ResolverTypeWrapper<ChunkPiece>;
  ChunkSentence: ResolverTypeWrapper<ChunkSentence>;
  ChunkTranslationApproval: ChunkTranslationApproval;
  ClaimedJob: ResolverTypeWrapper<ClaimedJobModel>;
  ClauseKind: ClauseKind;
  CompletionQuestion: ResolverTypeWrapper<QuestionModel>;
  CompletionVariant: CompletionVariant;
  ConversationHostInput: ConversationHostInput;
  ConversationVoiceoverInput: ConversationVoiceoverInput;
  CorrectAnswer: ResolverTypeWrapper<ResolversUnionTypes<ResolversTypes>['CorrectAnswer']>;
  CreateResourceInput: CreateResourceInput;
  DateTime: ResolverTypeWrapper<Scalars['DateTime']['output']>;
  DictionaryCard: ResolverTypeWrapper<DictionaryCard>;
  DictionaryDetailsProgress: ResolverTypeWrapper<DictionaryDetailsProgress>;
  DictionaryEntry: ResolverTypeWrapper<DictionaryEntry>;
  DictionaryEntryInput: DictionaryEntryInput;
  DictionaryLesson: ResolverTypeWrapper<DictionaryLesson>;
  DictionaryOverview: ResolverTypeWrapper<DictionaryOverview>;
  DictionaryTranslation: ResolverTypeWrapper<DictionaryTranslation>;
  DictionaryWord: ResolverTypeWrapper<DictionaryWord>;
  DraftAnalysis: ResolverTypeWrapper<DraftAnalysis>;
  DraftChunkTranslations: ResolverTypeWrapper<DraftChunkTranslations>;
  DraftTranslations: ResolverTypeWrapper<DraftTranslations>;
  EditorialLocalization: ResolverTypeWrapper<EditorialLocalizationModel>;
  EditorialResource: ResolverTypeWrapper<EditorialResourceModel>;
  EditorialSense: ResolverTypeWrapper<EditorialSenseModel>;
  ExamLabel: ResolverTypeWrapper<ExamLabelModel>;
  ExercisePayload: ResolverTypeWrapper<Scalars['ExercisePayload']['output']>;
  ExerciseSet: ResolverTypeWrapper<ExerciseSetModel>;
  Float: ResolverTypeWrapper<Scalars['Float']['output']>;
  GapAnswer: ResolverTypeWrapper<GapAnswer>;
  GapAnswerInput: GapAnswerInput;
  GapFillQuestion: ResolverTypeWrapper<QuestionModel>;
  GapFillSegment: ResolverTypeWrapper<ResolversUnionTypes<ResolversTypes>['GapFillSegment']>;
  GapSegment: ResolverTypeWrapper<GapSegment>;
  GapsAnswer: ResolverTypeWrapper<GapsAnswer>;
  GradePracticeInput: GradePracticeInput;
  Health: ResolverTypeWrapper<Health>;
  HealthStatus: HealthStatus;
  ID: ResolverTypeWrapper<Scalars['ID']['output']>;
  Int: ResolverTypeWrapper<Scalars['Int']['output']>;
  JobPayload: ResolverTypeWrapper<Scalars['JobPayload']['output']>;
  Judgement: Judgement;
  JudgementAnswer: ResolverTypeWrapper<JudgementAnswer>;
  LessonChecklist: ResolverTypeWrapper<LessonChecklist>;
  LessonDownload: ResolverTypeWrapper<LessonDownload>;
  LessonDownloadFile: LessonDownloadFile;
  LessonDownloadFormat: LessonDownloadFormat;
  LessonPart: LessonPart;
  LessonWord: ResolverTypeWrapper<LessonWord>;
  LexicalCollectionResource: ResolverTypeWrapper<PublishedResourceModel>;
  LexicalEntry: ResolverTypeWrapper<LexicalEntryModel>;
  LexicalEntryKind: LexicalEntryKind;
  LexicalExample: ResolverTypeWrapper<LexicalExample>;
  LexicalExampleInput: LexicalExampleInput;
  LexicalItem: ResolverTypeWrapper<LexicalItem>;
  LexicalItemApproval: LexicalItemApproval;
  LexicalItemContent: ResolverTypeWrapper<ResolversInterfaceTypes<ResolversTypes>['LexicalItemContent']>;
  LexicalItemExample: ResolverTypeWrapper<LexicalItemExample>;
  LexicalItemKind: LexicalItemKind;
  LexicalItemLanguage: ResolverTypeWrapper<LexicalItemLanguage>;
  LexicalItemNote: ResolverTypeWrapper<LexicalItemNote>;
  LexicalItemSource: LexicalItemSource;
  LexicalItemStatus: LexicalItemStatus;
  LexicalItemSynonym: ResolverTypeWrapper<LexicalItemSynonym>;
  LexicalItemTranslation: ResolverTypeWrapper<LexicalItemTranslation>;
  LexicalSense: ResolverTypeWrapper<LexicalSenseModel>;
  LexicalSheetRead: ResolverTypeWrapper<LexicalSheetRead>;
  LexicalSuggestions: ResolverTypeWrapper<LexicalSuggestions>;
  ListeningResource: ResolverTypeWrapper<PublishedResourceModel>;
  LocalAi: ResolverTypeWrapper<LocalAi>;
  LocalAiModel: ResolverTypeWrapper<LocalAiModel>;
  LocalAiSlot: ResolverTypeWrapper<LocalAiSlot>;
  LocalAiSlotId: LocalAiSlotId;
  LocalAiState: LocalAiState;
  ManageLexicalSenseInput: ManageLexicalSenseInput;
  MatchAnswer: ResolverTypeWrapper<MatchAnswer>;
  MatchAnswerInput: MatchAnswerInput;
  MatchesAnswer: ResolverTypeWrapper<MatchesAnswer>;
  MatchingItem: ResolverTypeWrapper<MatchingItem>;
  MatchingQuestion: ResolverTypeWrapper<QuestionModel>;
  MatchingVariant: MatchingVariant;
  MediaUpload: ResolverTypeWrapper<MediaUpload>;
  Membership: ResolverTypeWrapper<MembershipModel>;
  MultipleChoiceQuestion: ResolverTypeWrapper<QuestionModel>;
  Mutation: ResolverTypeWrapper<Record<PropertyKey, never>>;
  PageInfo: ResolverTypeWrapper<PageInfo>;
  PracticeAnswerInput: PracticeAnswerInput;
  PracticeResult: ResolverTypeWrapper<Omit<PracticeResult, 'questions'> & { questions: Array<ResolversTypes['QuestionResult']> }>;
  Preparation: ResolverTypeWrapper<Preparation>;
  PreparationLanguage: ResolverTypeWrapper<PreparationLanguage>;
  PreparationStep: PreparationStep;
  Pronunciation: ResolverTypeWrapper<Pronunciation>;
  PronunciationInput: PronunciationInput;
  PublicChunk: ResolverTypeWrapper<PublicChunk>;
  PublicChunkTranslation: ResolverTypeWrapper<PublicChunkTranslation>;
  PublicLexicalItem: ResolverTypeWrapper<PublicLexicalItem>;
  PublicSentenceAnalysis: ResolverTypeWrapper<PublicSentenceAnalysis>;
  PublicSpeakingQuestion: ResolverTypeWrapper<PublicSpeakingQuestion>;
  PublicSpeakingQuestionItem: ResolverTypeWrapper<PublicSpeakingQuestionItem>;
  PublicTranslation: ResolverTypeWrapper<PublicTranslation>;
  PublicWritingQuestion: ResolverTypeWrapper<PublicWritingQuestion>;
  PublicWritingQuestionItem: ResolverTypeWrapper<PublicWritingQuestionItem>;
  Query: ResolverTypeWrapper<Record<PropertyKey, never>>;
  Question: ResolverTypeWrapper<QuestionModel>;
  QuestionOption: ResolverTypeWrapper<QuestionOptionModel>;
  QuestionResult: ResolverTypeWrapper<Omit<QuestionResult, 'correctAnswer'> & { correctAnswer: ResolversTypes['CorrectAnswer'] }>;
  QuestionSuggestion: ResolverTypeWrapper<QuestionSuggestion>;
  QuestionSuggestionStatus: QuestionSuggestionStatus;
  QuestionSuggestions: ResolverTypeWrapper<QuestionSuggestions>;
  QuestionType: QuestionType;
  ReadingResource: ResolverTypeWrapper<PublishedResourceModel>;
  Resource: ResolverTypeWrapper<PublishedResourceModel>;
  ResourceConnection: ResolverTypeWrapper<Omit<ResourceConnection, 'nodes'> & { nodes: Array<ResolversTypes['Resource']> }>;
  ResourceFilter: ResourceFilter;
  ResourceKind: ResourceKind;
  Revision: ResolverTypeWrapper<RevisionModel>;
  RevisionStatus: RevisionStatus;
  RichText: ResolverTypeWrapper<Scalars['RichText']['output']>;
  SenseRevision: ResolverTypeWrapper<SenseRevisionModel>;
  SentenceAnalysis: ResolverTypeWrapper<SentenceAnalysis>;
  SentenceBankCount: ResolverTypeWrapper<SentenceBankCount>;
  SentenceBankOverview: ResolverTypeWrapper<SentenceBankOverview>;
  SentenceBankPrompt: ResolverTypeWrapper<SentenceBankPrompt>;
  SentenceClause: ResolverTypeWrapper<SentenceClause>;
  SentenceClauseInput: SentenceClauseInput;
  SentencePart: ResolverTypeWrapper<SentencePart>;
  SentencePartInput: SentencePartInput;
  SentencePrompt: ResolverTypeWrapper<SentencePrompt>;
  SentenceRole: SentenceRole;
  SentenceTopic: SentenceTopic;
  SentenceTranslation: ResolverTypeWrapper<SentenceTranslation>;
  ShortAnswerQuestion: ResolverTypeWrapper<QuestionModel>;
  SingleChoiceQuestion: ResolverTypeWrapper<QuestionModel>;
  Site: ResolverTypeWrapper<SiteModel>;
  SiteRole: SiteRole;
  SlugAvailability: ResolverTypeWrapper<SlugAvailability>;
  SpeakerNames: ResolverTypeWrapper<SpeakerNames>;
  SpeakerNamesInput: SpeakerNamesInput;
  SpeakingAnswerFix: ResolverTypeWrapper<SpeakingAnswerFix>;
  SpeakingAnswerKind: SpeakingAnswerKind;
  SpeakingBankAuto: ResolverTypeWrapper<SpeakingBankAuto>;
  SpeakingBankAutoInput: SpeakingBankAutoInput;
  SpeakingBankCount: ResolverTypeWrapper<SpeakingBankCount>;
  SpeakingBankOverview: ResolverTypeWrapper<SpeakingBankOverview>;
  SpeakingBankQuestion: ResolverTypeWrapper<SpeakingBankQuestion>;
  SpeakingHintLine: ResolverTypeWrapper<SpeakingHintLine>;
  SpeakingHintLineInput: SpeakingHintLineInput;
  SpeakingHintStructure: ResolverTypeWrapper<SpeakingHintStructure>;
  SpeakingHintStructureInput: SpeakingHintStructureInput;
  SpeakingHints: ResolverTypeWrapper<SpeakingHints>;
  SpeakingHintsInput: SpeakingHintsInput;
  SpeakingImportQuestionInput: SpeakingImportQuestionInput;
  SpeakingImportResult: ResolverTypeWrapper<SpeakingImportResult>;
  SpeakingPart: SpeakingPart;
  SpeakingTask: ResolverTypeWrapper<SpeakingTask>;
  SpeakingTaskPhase: SpeakingTaskPhase;
  SpeakingTranslation: ResolverTypeWrapper<SpeakingTranslation>;
  SpeakingVoice: ResolverTypeWrapper<SpeakingVoice>;
  SpeakingVoiceFile: ResolverTypeWrapper<SpeakingVoiceFile>;
  String: ResolverTypeWrapper<Scalars['String']['output']>;
  TextAnswer: ResolverTypeWrapper<TextAnswer>;
  TextOccurrence: ResolverTypeWrapper<TextOccurrence>;
  TextSegment: ResolverTypeWrapper<TextSegment>;
  Topic: ResolverTypeWrapper<TopicModel>;
  TrackSpeaker: ResolverTypeWrapper<TrackSpeaker>;
  TranslatedText: ResolverTypeWrapper<TranslatedText>;
  TranslatedTextInput: TranslatedTextInput;
  Translation: ResolverTypeWrapper<Translation>;
  TranslationApproval: TranslationApproval;
  TranslationInput: TranslationInput;
  TranslationSentence: ResolverTypeWrapper<TranslationSentence>;
  TranslationStatus: TranslationStatus;
  TrueFalseNotGivenQuestion: ResolverTypeWrapper<QuestionModel>;
  UpdateDraftInput: UpdateDraftInput;
  Viewer: ResolverTypeWrapper<ViewerModel>;
  VocabularyItem: ResolverTypeWrapper<VocabularyItemModel>;
  VocabularySuggestion: ResolverTypeWrapper<VocabularySuggestion>;
  VocabularySuggestionStatus: VocabularySuggestionStatus;
  VocabularySuggestions: ResolverTypeWrapper<VocabularySuggestions>;
  VocabularySuggestionsState: VocabularySuggestionsState;
  Voice: ResolverTypeWrapper<Voice>;
  VoiceAccent: VoiceAccent;
  VoiceCatalog: ResolverTypeWrapper<VoiceCatalog>;
  VoiceGender: VoiceGender;
  VoiceoverMode: VoiceoverMode;
  WordBankAdded: ResolverTypeWrapper<WordBankAdded>;
  WordDetails: ResolverTypeWrapper<WordDetails>;
  WordExample: ResolverTypeWrapper<WordExample>;
  WordFamilyMember: ResolverTypeWrapper<WordFamilyMember>;
  WordMeaning: ResolverTypeWrapper<WordMeaning>;
  WordSynonym: ResolverTypeWrapper<WordSynonym>;
  WordTiming: ResolverTypeWrapper<WordTiming>;
  WritingBankAuto: ResolverTypeWrapper<WritingBankAuto>;
  WritingBankAutoInput: WritingBankAutoInput;
  WritingBankCount: ResolverTypeWrapper<WritingBankCount>;
  WritingBankHints: ResolverTypeWrapper<WritingBankHints>;
  WritingBankItem: ResolverTypeWrapper<WritingBankItem>;
  WritingBankMissing: ResolverTypeWrapper<WritingBankMissing>;
  WritingBankOverview: ResolverTypeWrapper<WritingBankOverview>;
  WritingBankQuestion: ResolverTypeWrapper<WritingBankQuestion>;
  WritingBankStatus: WritingBankStatus;
  WritingBatchAction: WritingBatchAction;
  WritingBatchResult: ResolverTypeWrapper<WritingBatchResult>;
  WritingCategory: WritingCategory;
  WritingCorrection: ResolverTypeWrapper<WritingCorrection>;
  WritingHints: ResolverTypeWrapper<WritingHints>;
  WritingHintsInput: WritingHintsInput;
  WritingIssue: ResolverTypeWrapper<WritingIssue>;
  WritingQuestionStatus: WritingQuestionStatus;
  WritingRelevance: ResolverTypeWrapper<WritingRelevance>;
  WritingReview: ResolverTypeWrapper<WritingReview>;
  WritingRewrite: ResolverTypeWrapper<WritingRewrite>;
  WritingRewrites: ResolverTypeWrapper<WritingRewrites>;
  WritingSample: ResolverTypeWrapper<WritingSample>;
  WritingSampleInput: WritingSampleInput;
  WritingSamples: ResolverTypeWrapper<WritingSamples>;
  WritingSamplesInput: WritingSamplesInput;
  WritingSimilarQuestion: ResolverTypeWrapper<WritingSimilarQuestion>;
  WritingStructure: ResolverTypeWrapper<WritingStructure>;
  WritingStructureInput: WritingStructureInput;
  YesNoNotGivenQuestion: ResolverTypeWrapper<QuestionModel>;
};

/** Mapping between all available schema types and the resolvers parents */
export type ResolversParentTypes = {
  AnalysisApproval: AnalysisApproval;
  AnalysisSentence: AnalysisSentence;
  ArticleResource: PublishedResourceModel;
  AudioTrack: AudioTrackModel;
  AutoLessonInput: AutoLessonInput;
  Boolean: Scalars['Boolean']['output'];
  BuiltSentenceCheck: BuiltSentenceCheck;
  BuiltSpeakingAnswer: BuiltSpeakingAnswer;
  ChatCorrection: ChatCorrection;
  ChatMessageInput: ChatMessageInput;
  ChatTurn: ChatTurn;
  ChoiceAnswer: ChoiceAnswer;
  ChoicesAnswer: ChoicesAnswer;
  ChunkLink: ChunkLink;
  ChunkPiece: ChunkPiece;
  ChunkSentence: ChunkSentence;
  ChunkTranslationApproval: ChunkTranslationApproval;
  ClaimedJob: ClaimedJobModel;
  CompletionQuestion: QuestionModel;
  ConversationHostInput: ConversationHostInput;
  ConversationVoiceoverInput: ConversationVoiceoverInput;
  CorrectAnswer: ResolversUnionTypes<ResolversParentTypes>['CorrectAnswer'];
  CreateResourceInput: CreateResourceInput;
  DateTime: Scalars['DateTime']['output'];
  DictionaryCard: DictionaryCard;
  DictionaryDetailsProgress: DictionaryDetailsProgress;
  DictionaryEntry: DictionaryEntry;
  DictionaryEntryInput: DictionaryEntryInput;
  DictionaryLesson: DictionaryLesson;
  DictionaryOverview: DictionaryOverview;
  DictionaryTranslation: DictionaryTranslation;
  DictionaryWord: DictionaryWord;
  DraftAnalysis: DraftAnalysis;
  DraftChunkTranslations: DraftChunkTranslations;
  DraftTranslations: DraftTranslations;
  EditorialLocalization: EditorialLocalizationModel;
  EditorialResource: EditorialResourceModel;
  EditorialSense: EditorialSenseModel;
  ExamLabel: ExamLabelModel;
  ExercisePayload: Scalars['ExercisePayload']['output'];
  ExerciseSet: ExerciseSetModel;
  Float: Scalars['Float']['output'];
  GapAnswer: GapAnswer;
  GapAnswerInput: GapAnswerInput;
  GapFillQuestion: QuestionModel;
  GapFillSegment: ResolversUnionTypes<ResolversParentTypes>['GapFillSegment'];
  GapSegment: GapSegment;
  GapsAnswer: GapsAnswer;
  GradePracticeInput: GradePracticeInput;
  Health: Health;
  ID: Scalars['ID']['output'];
  Int: Scalars['Int']['output'];
  JobPayload: Scalars['JobPayload']['output'];
  JudgementAnswer: JudgementAnswer;
  LessonChecklist: LessonChecklist;
  LessonDownload: LessonDownload;
  LessonWord: LessonWord;
  LexicalCollectionResource: PublishedResourceModel;
  LexicalEntry: LexicalEntryModel;
  LexicalExample: LexicalExample;
  LexicalExampleInput: LexicalExampleInput;
  LexicalItem: LexicalItem;
  LexicalItemApproval: LexicalItemApproval;
  LexicalItemContent: ResolversInterfaceTypes<ResolversParentTypes>['LexicalItemContent'];
  LexicalItemExample: LexicalItemExample;
  LexicalItemLanguage: LexicalItemLanguage;
  LexicalItemNote: LexicalItemNote;
  LexicalItemSynonym: LexicalItemSynonym;
  LexicalItemTranslation: LexicalItemTranslation;
  LexicalSense: LexicalSenseModel;
  LexicalSheetRead: LexicalSheetRead;
  LexicalSuggestions: LexicalSuggestions;
  ListeningResource: PublishedResourceModel;
  LocalAi: LocalAi;
  LocalAiModel: LocalAiModel;
  LocalAiSlot: LocalAiSlot;
  ManageLexicalSenseInput: ManageLexicalSenseInput;
  MatchAnswer: MatchAnswer;
  MatchAnswerInput: MatchAnswerInput;
  MatchesAnswer: MatchesAnswer;
  MatchingItem: MatchingItem;
  MatchingQuestion: QuestionModel;
  MediaUpload: MediaUpload;
  Membership: MembershipModel;
  MultipleChoiceQuestion: QuestionModel;
  Mutation: Record<PropertyKey, never>;
  PageInfo: PageInfo;
  PracticeAnswerInput: PracticeAnswerInput;
  PracticeResult: Omit<PracticeResult, 'questions'> & { questions: Array<ResolversParentTypes['QuestionResult']> };
  Preparation: Preparation;
  PreparationLanguage: PreparationLanguage;
  Pronunciation: Pronunciation;
  PronunciationInput: PronunciationInput;
  PublicChunk: PublicChunk;
  PublicChunkTranslation: PublicChunkTranslation;
  PublicLexicalItem: PublicLexicalItem;
  PublicSentenceAnalysis: PublicSentenceAnalysis;
  PublicSpeakingQuestion: PublicSpeakingQuestion;
  PublicSpeakingQuestionItem: PublicSpeakingQuestionItem;
  PublicTranslation: PublicTranslation;
  PublicWritingQuestion: PublicWritingQuestion;
  PublicWritingQuestionItem: PublicWritingQuestionItem;
  Query: Record<PropertyKey, never>;
  Question: QuestionModel;
  QuestionOption: QuestionOptionModel;
  QuestionResult: Omit<QuestionResult, 'correctAnswer'> & { correctAnswer: ResolversParentTypes['CorrectAnswer'] };
  QuestionSuggestion: QuestionSuggestion;
  QuestionSuggestions: QuestionSuggestions;
  ReadingResource: PublishedResourceModel;
  Resource: PublishedResourceModel;
  ResourceConnection: Omit<ResourceConnection, 'nodes'> & { nodes: Array<ResolversParentTypes['Resource']> };
  ResourceFilter: ResourceFilter;
  Revision: RevisionModel;
  RichText: Scalars['RichText']['output'];
  SenseRevision: SenseRevisionModel;
  SentenceAnalysis: SentenceAnalysis;
  SentenceBankCount: SentenceBankCount;
  SentenceBankOverview: SentenceBankOverview;
  SentenceBankPrompt: SentenceBankPrompt;
  SentenceClause: SentenceClause;
  SentenceClauseInput: SentenceClauseInput;
  SentencePart: SentencePart;
  SentencePartInput: SentencePartInput;
  SentencePrompt: SentencePrompt;
  SentenceTranslation: SentenceTranslation;
  ShortAnswerQuestion: QuestionModel;
  SingleChoiceQuestion: QuestionModel;
  Site: SiteModel;
  SlugAvailability: SlugAvailability;
  SpeakerNames: SpeakerNames;
  SpeakerNamesInput: SpeakerNamesInput;
  SpeakingAnswerFix: SpeakingAnswerFix;
  SpeakingBankAuto: SpeakingBankAuto;
  SpeakingBankAutoInput: SpeakingBankAutoInput;
  SpeakingBankCount: SpeakingBankCount;
  SpeakingBankOverview: SpeakingBankOverview;
  SpeakingBankQuestion: SpeakingBankQuestion;
  SpeakingHintLine: SpeakingHintLine;
  SpeakingHintLineInput: SpeakingHintLineInput;
  SpeakingHintStructure: SpeakingHintStructure;
  SpeakingHintStructureInput: SpeakingHintStructureInput;
  SpeakingHints: SpeakingHints;
  SpeakingHintsInput: SpeakingHintsInput;
  SpeakingImportQuestionInput: SpeakingImportQuestionInput;
  SpeakingImportResult: SpeakingImportResult;
  SpeakingTask: SpeakingTask;
  SpeakingTranslation: SpeakingTranslation;
  SpeakingVoice: SpeakingVoice;
  SpeakingVoiceFile: SpeakingVoiceFile;
  String: Scalars['String']['output'];
  TextAnswer: TextAnswer;
  TextOccurrence: TextOccurrence;
  TextSegment: TextSegment;
  Topic: TopicModel;
  TrackSpeaker: TrackSpeaker;
  TranslatedText: TranslatedText;
  TranslatedTextInput: TranslatedTextInput;
  Translation: Translation;
  TranslationApproval: TranslationApproval;
  TranslationInput: TranslationInput;
  TranslationSentence: TranslationSentence;
  TrueFalseNotGivenQuestion: QuestionModel;
  UpdateDraftInput: UpdateDraftInput;
  Viewer: ViewerModel;
  VocabularyItem: VocabularyItemModel;
  VocabularySuggestion: VocabularySuggestion;
  VocabularySuggestions: VocabularySuggestions;
  Voice: Voice;
  VoiceCatalog: VoiceCatalog;
  WordBankAdded: WordBankAdded;
  WordDetails: WordDetails;
  WordExample: WordExample;
  WordFamilyMember: WordFamilyMember;
  WordMeaning: WordMeaning;
  WordSynonym: WordSynonym;
  WordTiming: WordTiming;
  WritingBankAuto: WritingBankAuto;
  WritingBankAutoInput: WritingBankAutoInput;
  WritingBankCount: WritingBankCount;
  WritingBankHints: WritingBankHints;
  WritingBankItem: WritingBankItem;
  WritingBankMissing: WritingBankMissing;
  WritingBankOverview: WritingBankOverview;
  WritingBankQuestion: WritingBankQuestion;
  WritingBatchResult: WritingBatchResult;
  WritingCorrection: WritingCorrection;
  WritingHints: WritingHints;
  WritingHintsInput: WritingHintsInput;
  WritingIssue: WritingIssue;
  WritingRelevance: WritingRelevance;
  WritingReview: WritingReview;
  WritingRewrite: WritingRewrite;
  WritingRewrites: WritingRewrites;
  WritingSample: WritingSample;
  WritingSampleInput: WritingSampleInput;
  WritingSamples: WritingSamples;
  WritingSamplesInput: WritingSamplesInput;
  WritingSimilarQuestion: WritingSimilarQuestion;
  WritingStructure: WritingStructure;
  WritingStructureInput: WritingStructureInput;
  YesNoNotGivenQuestion: QuestionModel;
};

export type AnalysisSentenceResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['AnalysisSentence'] = ResolversParentTypes['AnalysisSentence']> = {
  analysis?: Resolver<Maybe<ResolversTypes['SentenceAnalysis']>, ParentType, ContextType>;
  blockId?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  end?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  source?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  start?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
};

export type ArticleResourceResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['ArticleResource'] = ResolversParentTypes['ArticleResource']> = {
  body?: Resolver<ResolversTypes['RichText'], ParentType, ContextType>;
  cefrLevel?: Resolver<Maybe<ResolversTypes['CefrLevel']>, ParentType, ContextType>;
  examLabels?: Resolver<Array<ResolversTypes['ExamLabel']>, ParentType, ContextType>;
  exerciseSets?: Resolver<Array<ResolversTypes['ExerciseSet']>, ParentType, ContextType>;
  id?: Resolver<ResolversTypes['ID'], ParentType, ContextType>;
  kind?: Resolver<ResolversTypes['ResourceKind'], ParentType, ContextType>;
  locale?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  publishedAt?: Resolver<ResolversTypes['DateTime'], ParentType, ContextType>;
  revisionNo?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  slug?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  summary?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  title?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  topics?: Resolver<Array<ResolversTypes['Topic']>, ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
};

export type AudioTrackResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['AudioTrack'] = ResolversParentTypes['AudioTrack']> = {
  accent?: Resolver<ResolversTypes['VoiceAccent'], ParentType, ContextType>;
  characters?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  createdAt?: Resolver<ResolversTypes['DateTime'], ParentType, ContextType>;
  durationMs?: Resolver<Maybe<ResolversTypes['Int']>, ParentType, ContextType>;
  error?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  gender?: Resolver<ResolversTypes['VoiceGender'], ParentType, ContextType>;
  id?: Resolver<ResolversTypes['ID'], ParentType, ContextType>;
  label?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  mode?: Resolver<ResolversTypes['VoiceoverMode'], ParentType, ContextType>;
  modelId?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  speakers?: Resolver<Array<ResolversTypes['TrackSpeaker']>, ParentType, ContextType>;
  stale?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType>;
  status?: Resolver<ResolversTypes['AudioTrackStatus'], ParentType, ContextType>;
  url?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  voiceName?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  wordTimings?: Resolver<Array<ResolversTypes['WordTiming']>, ParentType, ContextType>;
};

export type BuiltSentenceCheckResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['BuiltSentenceCheck'] = ResolversParentTypes['BuiltSentenceCheck']> = {
  correction?: Resolver<ResolversTypes['WritingCorrection'], ParentType, ContextType>;
  isCorrect?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType>;
  missing?: Resolver<Array<ResolversTypes['String']>, ParentType, ContextType>;
};

export type BuiltSpeakingAnswerResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['BuiltSpeakingAnswer'] = ResolversParentTypes['BuiltSpeakingAnswer']> = {
  answer?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  fixes?: Resolver<Array<ResolversTypes['SpeakingAnswerFix']>, ParentType, ContextType>;
  tip?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
};

export type ChatCorrectionResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['ChatCorrection'] = ResolversParentTypes['ChatCorrection']> = {
  corrected?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  issues?: Resolver<Array<ResolversTypes['WritingIssue']>, ParentType, ContextType>;
  original?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
};

export type ChatTurnResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['ChatTurn'] = ResolversParentTypes['ChatTurn']> = {
  correction?: Resolver<Maybe<ResolversTypes['ChatCorrection']>, ParentType, ContextType>;
  reply?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
};

export type ChoiceAnswerResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['ChoiceAnswer'] = ResolversParentTypes['ChoiceAnswer']> = {
  optionId?: Resolver<ResolversTypes['ID'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
};

export type ChoicesAnswerResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['ChoicesAnswer'] = ResolversParentTypes['ChoicesAnswer']> = {
  optionIds?: Resolver<Array<ResolversTypes['ID']>, ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
};

export type ChunkLinkResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['ChunkLink'] = ResolversParentTypes['ChunkLink']> = {
  end?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  role?: Resolver<Maybe<ResolversTypes['SentenceRole']>, ParentType, ContextType>;
  start?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  targetEnd?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  targetStart?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
};

export type ChunkPieceResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['ChunkPiece'] = ResolversParentTypes['ChunkPiece']> = {
  end?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  role?: Resolver<ResolversTypes['SentenceRole'], ParentType, ContextType>;
  source?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  start?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  text?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
};

export type ChunkSentenceResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['ChunkSentence'] = ResolversParentTypes['ChunkSentence']> = {
  autoApproved?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType>;
  blockId?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  chunks?: Resolver<Array<ResolversTypes['ChunkPiece']>, ParentType, ContextType>;
  end?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  source?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  start?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  status?: Resolver<Maybe<ResolversTypes['TranslationStatus']>, ParentType, ContextType>;
  translationId?: Resolver<Maybe<ResolversTypes['ID']>, ParentType, ContextType>;
};

export type ClaimedJobResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['ClaimedJob'] = ResolversParentTypes['ClaimedJob']> = {
  attempt?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  claimToken?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  id?: Resolver<ResolversTypes['ID'], ParentType, ContextType>;
  payload?: Resolver<ResolversTypes['JobPayload'], ParentType, ContextType>;
  type?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
};

export type CompletionQuestionResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['CompletionQuestion'] = ResolversParentTypes['CompletionQuestion']> = {
  id?: Resolver<ResolversTypes['ID'], ParentType, ContextType>;
  points?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  position?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  segments?: Resolver<Array<ResolversTypes['GapFillSegment']>, ParentType, ContextType>;
  type?: Resolver<ResolversTypes['QuestionType'], ParentType, ContextType>;
  variant?: Resolver<ResolversTypes['CompletionVariant'], ParentType, ContextType>;
  wordBox?: Resolver<Maybe<Array<ResolversTypes['String']>>, ParentType, ContextType>;
  wordLimit?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
};

export type CorrectAnswerResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['CorrectAnswer'] = ResolversParentTypes['CorrectAnswer']> = {
  __resolveType: TypeResolveFn<'ChoiceAnswer' | 'ChoicesAnswer' | 'GapsAnswer' | 'JudgementAnswer' | 'MatchesAnswer' | 'TextAnswer', ParentType, ContextType>;
};

export interface DateTimeScalarConfig extends GraphQLScalarTypeConfig<ResolversTypes['DateTime'], any> {
  name: 'DateTime';
}

export type DictionaryCardResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['DictionaryCard'] = ResolversParentTypes['DictionaryCard']> = {
  audioUk?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  audioUs?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  definition?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  id?: Resolver<ResolversTypes['ID'], ParentType, ContextType>;
  ipaUk?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  ipaUs?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  pos?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  translations?: Resolver<Array<ResolversTypes['DictionaryTranslation']>, ParentType, ContextType>;
  word?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
};

export type DictionaryDetailsProgressResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['DictionaryDetailsProgress'] = ResolversParentTypes['DictionaryDetailsProgress']> = {
  chunksLeft?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  commonDone?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  commonTotal?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  done?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  failed?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  restingUntil?: Resolver<Maybe<ResolversTypes['DateTime']>, ParentType, ContextType>;
  total?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  waitingForApproval?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType>;
  working?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType>;
};

export type DictionaryEntryResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['DictionaryEntry'] = ResolversParentTypes['DictionaryEntry']> = {
  audioError?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  audioUk?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  audioUs?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  commonRank?: Resolver<Maybe<ResolversTypes['Int']>, ParentType, ContextType>;
  definition?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  details?: Resolver<Maybe<ResolversTypes['WordDetails']>, ParentType, ContextType>;
  detailsError?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  id?: Resolver<ResolversTypes['ID'], ParentType, ContextType>;
  ipaUk?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  ipaUs?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  pos?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  translations?: Resolver<Array<ResolversTypes['DictionaryTranslation']>, ParentType, ContextType>;
  word?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
};

export type DictionaryLessonResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['DictionaryLesson'] = ResolversParentTypes['DictionaryLesson']> = {
  slug?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  title?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
};

export type DictionaryOverviewResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['DictionaryOverview'] = ResolversParentTypes['DictionaryOverview']> = {
  charactersLimit?: Resolver<Maybe<ResolversTypes['Int']>, ParentType, ContextType>;
  charactersUsed?: Resolver<Maybe<ResolversTypes['Int']>, ParentType, ContextType>;
  details?: Resolver<ResolversTypes['DictionaryDetailsProgress'], ParentType, ContextType>;
  entries?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  failedVoices?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  lessonsWithoutWords?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  machineTranslations?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  paused?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType>;
  usageCheckedAt?: Resolver<Maybe<ResolversTypes['DateTime']>, ParentType, ContextType>;
  voiceUk?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  voiceUs?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  waitingVoices?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  warning?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType>;
  withoutVietnamese?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  wordBank?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
};

export type DictionaryTranslationResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['DictionaryTranslation'] = ResolversParentTypes['DictionaryTranslation']> = {
  language?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  source?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  text?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
};

export type DictionaryWordResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['DictionaryWord'] = ResolversParentTypes['DictionaryWord']> = {
  audioUk?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  audioUs?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  definition?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  details?: Resolver<Maybe<ResolversTypes['WordDetails']>, ParentType, ContextType>;
  ipaUk?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  ipaUs?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  lessons?: Resolver<Array<ResolversTypes['DictionaryLesson']>, ParentType, ContextType>;
  pos?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  translations?: Resolver<Array<ResolversTypes['DictionaryTranslation']>, ParentType, ContextType>;
  word?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
};

export type DraftAnalysisResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['DraftAnalysis'] = ResolversParentTypes['DraftAnalysis']> = {
  sentences?: Resolver<Array<ResolversTypes['AnalysisSentence']>, ParentType, ContextType>;
  state?: Resolver<ResolversTypes['VocabularySuggestionsState'], ParentType, ContextType>;
};

export type DraftChunkTranslationsResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['DraftChunkTranslations'] = ResolversParentTypes['DraftChunkTranslations']> = {
  locale?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  sentences?: Resolver<Array<ResolversTypes['ChunkSentence']>, ParentType, ContextType>;
  state?: Resolver<ResolversTypes['VocabularySuggestionsState'], ParentType, ContextType>;
  unanalysed?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  usedLanguageModel?: Resolver<Maybe<ResolversTypes['Boolean']>, ParentType, ContextType>;
};

export type DraftTranslationsResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['DraftTranslations'] = ResolversParentTypes['DraftTranslations']> = {
  linking?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType>;
  locale?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  sentences?: Resolver<Array<ResolversTypes['TranslationSentence']>, ParentType, ContextType>;
  state?: Resolver<ResolversTypes['VocabularySuggestionsState'], ParentType, ContextType>;
  unlinked?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  usedLanguageModel?: Resolver<Maybe<ResolversTypes['Boolean']>, ParentType, ContextType>;
};

export type EditorialLocalizationResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['EditorialLocalization'] = ResolversParentTypes['EditorialLocalization']> = {
  draft?: Resolver<Maybe<ResolversTypes['Revision']>, ParentType, ContextType>;
  id?: Resolver<ResolversTypes['ID'], ParentType, ContextType>;
  locale?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  published?: Resolver<Maybe<ResolversTypes['Revision']>, ParentType, ContextType>;
  slug?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
};

export type EditorialResourceResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['EditorialResource'] = ResolversParentTypes['EditorialResource']> = {
  archivedAt?: Resolver<Maybe<ResolversTypes['DateTime']>, ParentType, ContextType>;
  createdAt?: Resolver<ResolversTypes['DateTime'], ParentType, ContextType>;
  id?: Resolver<ResolversTypes['ID'], ParentType, ContextType>;
  kind?: Resolver<ResolversTypes['ResourceKind'], ParentType, ContextType>;
  localizations?: Resolver<Array<ResolversTypes['EditorialLocalization']>, ParentType, ContextType>;
  site?: Resolver<ResolversTypes['Site'], ParentType, ContextType>;
};

export type EditorialSenseResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['EditorialSense'] = ResolversParentTypes['EditorialSense']> = {
  draft?: Resolver<Maybe<ResolversTypes['SenseRevision']>, ParentType, ContextType>;
  entry?: Resolver<ResolversTypes['LexicalEntry'], ParentType, ContextType>;
  id?: Resolver<ResolversTypes['ID'], ParentType, ContextType>;
  partOfSpeech?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  published?: Resolver<Maybe<ResolversTypes['SenseRevision']>, ParentType, ContextType>;
  senseKey?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  site?: Resolver<ResolversTypes['Site'], ParentType, ContextType>;
};

export type ExamLabelResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['ExamLabel'] = ResolversParentTypes['ExamLabel']> = {
  code?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  id?: Resolver<ResolversTypes['ID'], ParentType, ContextType>;
  name?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
};

export interface ExercisePayloadScalarConfig extends GraphQLScalarTypeConfig<ResolversTypes['ExercisePayload'], any> {
  name: 'ExercisePayload';
}

export type ExerciseSetResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['ExerciseSet'] = ResolversParentTypes['ExerciseSet']> = {
  id?: Resolver<ResolversTypes['ID'], ParentType, ContextType>;
  instructions?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  questions?: Resolver<Array<ResolversTypes['Question']>, ParentType, ContextType>;
  title?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
};

export type GapAnswerResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['GapAnswer'] = ResolversParentTypes['GapAnswer']> = {
  gapId?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  text?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
};

export type GapFillQuestionResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['GapFillQuestion'] = ResolversParentTypes['GapFillQuestion']> = {
  id?: Resolver<ResolversTypes['ID'], ParentType, ContextType>;
  points?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  position?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  segments?: Resolver<Array<ResolversTypes['GapFillSegment']>, ParentType, ContextType>;
  type?: Resolver<ResolversTypes['QuestionType'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
};

export type GapFillSegmentResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['GapFillSegment'] = ResolversParentTypes['GapFillSegment']> = {
  __resolveType: TypeResolveFn<'GapSegment' | 'TextSegment', ParentType, ContextType>;
};

export type GapSegmentResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['GapSegment'] = ResolversParentTypes['GapSegment']> = {
  gapId?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
};

export type GapsAnswerResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['GapsAnswer'] = ResolversParentTypes['GapsAnswer']> = {
  gaps?: Resolver<Array<ResolversTypes['GapAnswer']>, ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
};

export type HealthResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['Health'] = ResolversParentTypes['Health']> = {
  database?: Resolver<ResolversTypes['HealthStatus'], ParentType, ContextType>;
  status?: Resolver<ResolversTypes['HealthStatus'], ParentType, ContextType>;
};

export interface JobPayloadScalarConfig extends GraphQLScalarTypeConfig<ResolversTypes['JobPayload'], any> {
  name: 'JobPayload';
}

export type JudgementAnswerResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['JudgementAnswer'] = ResolversParentTypes['JudgementAnswer']> = {
  judgement?: Resolver<ResolversTypes['Judgement'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
};

export type LessonChecklistResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['LessonChecklist'] = ResolversParentTypes['LessonChecklist']> = {
  missing?: Resolver<Array<ResolversTypes['LessonPart']>, ParentType, ContextType>;
  questions?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType>;
  script?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType>;
  vocabulary?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType>;
  voiceover?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType>;
};

export type LessonDownloadResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['LessonDownload'] = ResolversParentTypes['LessonDownload']> = {
  file?: Resolver<ResolversTypes['LessonDownloadFile'], ParentType, ContextType>;
  format?: Resolver<ResolversTypes['LessonDownloadFormat'], ParentType, ContextType>;
  url?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
};

export type LessonWordResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['LessonWord'] = ResolversParentTypes['LessonWord']> = {
  blockId?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  end?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  entryId?: Resolver<ResolversTypes['ID'], ParentType, ContextType>;
  form?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  phraseStart?: Resolver<Maybe<ResolversTypes['Int']>, ParentType, ContextType>;
  start?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
};

export type LexicalCollectionResourceResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['LexicalCollectionResource'] = ResolversParentTypes['LexicalCollectionResource']> = {
  body?: Resolver<ResolversTypes['RichText'], ParentType, ContextType>;
  cefrLevel?: Resolver<Maybe<ResolversTypes['CefrLevel']>, ParentType, ContextType>;
  examLabels?: Resolver<Array<ResolversTypes['ExamLabel']>, ParentType, ContextType>;
  exerciseSets?: Resolver<Array<ResolversTypes['ExerciseSet']>, ParentType, ContextType>;
  id?: Resolver<ResolversTypes['ID'], ParentType, ContextType>;
  items?: Resolver<Array<ResolversTypes['LexicalSense']>, ParentType, ContextType>;
  kind?: Resolver<ResolversTypes['ResourceKind'], ParentType, ContextType>;
  locale?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  publishedAt?: Resolver<ResolversTypes['DateTime'], ParentType, ContextType>;
  revisionNo?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  slug?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  summary?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  title?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  topics?: Resolver<Array<ResolversTypes['Topic']>, ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
};

export type LexicalEntryResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['LexicalEntry'] = ResolversParentTypes['LexicalEntry']> = {
  displayForm?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  id?: Resolver<ResolversTypes['ID'], ParentType, ContextType>;
  kind?: Resolver<ResolversTypes['LexicalEntryKind'], ParentType, ContextType>;
  language?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  senses?: Resolver<Array<ResolversTypes['LexicalSense']>, ParentType, ContextType>;
};

export type LexicalExampleResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['LexicalExample'] = ResolversParentTypes['LexicalExample']> = {
  explanation?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  sentence?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
};

export type LexicalItemResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['LexicalItem'] = ResolversParentTypes['LexicalItem']> = {
  definition?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  examples?: Resolver<Array<ResolversTypes['LexicalItemExample']>, ParentType, ContextType>;
  id?: Resolver<ResolversTypes['ID'], ParentType, ContextType>;
  kind?: Resolver<ResolversTypes['LexicalItemKind'], ParentType, ContextType>;
  languages?: Resolver<Array<ResolversTypes['LexicalItemLanguage']>, ParentType, ContextType>;
  pairedWith?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  partOfSpeech?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  pronunciation?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  question?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  source?: Resolver<ResolversTypes['LexicalItemSource'], ParentType, ContextType>;
  status?: Resolver<ResolversTypes['LexicalItemStatus'], ParentType, ContextType>;
  synonyms?: Resolver<Array<ResolversTypes['LexicalItemSynonym']>, ParentType, ContextType>;
  text?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  usage?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
};

export type LexicalItemContentResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['LexicalItemContent'] = ResolversParentTypes['LexicalItemContent']> = {
  __resolveType: TypeResolveFn<'LexicalItem' | 'PublicLexicalItem', ParentType, ContextType>;
};

export type LexicalItemExampleResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['LexicalItemExample'] = ResolversParentTypes['LexicalItemExample']> = {
  inText?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType>;
  text?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  translations?: Resolver<Array<ResolversTypes['LexicalItemTranslation']>, ParentType, ContextType>;
};

export type LexicalItemLanguageResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['LexicalItemLanguage'] = ResolversParentTypes['LexicalItemLanguage']> = {
  definition?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  language?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  meaning?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  notes?: Resolver<Array<ResolversTypes['LexicalItemNote']>, ParentType, ContextType>;
};

export type LexicalItemNoteResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['LexicalItemNote'] = ResolversParentTypes['LexicalItemNote']> = {
  text?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  translation?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
};

export type LexicalItemSynonymResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['LexicalItemSynonym'] = ResolversParentTypes['LexicalItemSynonym']> = {
  note?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  text?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  translations?: Resolver<Array<ResolversTypes['LexicalItemTranslation']>, ParentType, ContextType>;
};

export type LexicalItemTranslationResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['LexicalItemTranslation'] = ResolversParentTypes['LexicalItemTranslation']> = {
  language?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  text?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
};

export type LexicalSenseResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['LexicalSense'] = ResolversParentTypes['LexicalSense']> = {
  cefrLevel?: Resolver<Maybe<ResolversTypes['CefrLevel']>, ParentType, ContextType>;
  definition?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  entry?: Resolver<ResolversTypes['LexicalEntry'], ParentType, ContextType>;
  examples?: Resolver<Array<ResolversTypes['LexicalExample']>, ParentType, ContextType>;
  id?: Resolver<ResolversTypes['ID'], ParentType, ContextType>;
  partOfSpeech?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  pronunciations?: Resolver<Array<ResolversTypes['Pronunciation']>, ParentType, ContextType>;
  register?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  revisionId?: Resolver<ResolversTypes['ID'], ParentType, ContextType>;
  senseKey?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  translations?: Resolver<Array<ResolversTypes['Translation']>, ParentType, ContextType>;
  usageNote?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
};

export type LexicalSheetReadResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['LexicalSheetRead'] = ResolversParentTypes['LexicalSheetRead']> = {
  added?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  updated?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
};

export type LexicalSuggestionsResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['LexicalSuggestions'] = ResolversParentTypes['LexicalSuggestions']> = {
  state?: Resolver<ResolversTypes['VocabularySuggestionsState'], ParentType, ContextType>;
  usedLanguageModel?: Resolver<Maybe<ResolversTypes['Boolean']>, ParentType, ContextType>;
};

export type ListeningResourceResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['ListeningResource'] = ResolversParentTypes['ListeningResource']> = {
  body?: Resolver<ResolversTypes['RichText'], ParentType, ContextType>;
  cefrLevel?: Resolver<Maybe<ResolversTypes['CefrLevel']>, ParentType, ContextType>;
  examLabels?: Resolver<Array<ResolversTypes['ExamLabel']>, ParentType, ContextType>;
  exerciseSets?: Resolver<Array<ResolversTypes['ExerciseSet']>, ParentType, ContextType>;
  id?: Resolver<ResolversTypes['ID'], ParentType, ContextType>;
  kind?: Resolver<ResolversTypes['ResourceKind'], ParentType, ContextType>;
  locale?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  publishedAt?: Resolver<ResolversTypes['DateTime'], ParentType, ContextType>;
  revisionNo?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  slug?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  summary?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  title?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  topics?: Resolver<Array<ResolversTypes['Topic']>, ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
};

export type LocalAiResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['LocalAi'] = ResolversParentTypes['LocalAi']> = {
  freeDiskGb?: Resolver<ResolversTypes['Float'], ParentType, ContextType>;
  memoryGb?: Resolver<ResolversTypes['Float'], ParentType, ContextType>;
  models?: Resolver<Array<ResolversTypes['LocalAiModel']>, ParentType, ContextType>;
  slots?: Resolver<Array<ResolversTypes['LocalAiSlot']>, ParentType, ContextType>;
};

export type LocalAiModelResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['LocalAiModel'] = ResolversParentTypes['LocalAiModel']> = {
  downloadError?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  downloaded?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType>;
  downloading?: Resolver<Maybe<ResolversTypes['Float']>, ParentType, ContextType>;
  file?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  id?: Resolver<ResolversTypes['ID'], ParentType, ContextType>;
  memoryGb?: Resolver<ResolversTypes['Float'], ParentType, ContextType>;
  name?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  note?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  sizeGb?: Resolver<ResolversTypes['Float'], ParentType, ContextType>;
};

export type LocalAiSlotResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['LocalAiSlot'] = ResolversParentTypes['LocalAiSlot']> = {
  error?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  external?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType>;
  id?: Resolver<ResolversTypes['LocalAiSlotId'], ParentType, ContextType>;
  model?: Resolver<Maybe<ResolversTypes['ID']>, ParentType, ContextType>;
  port?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  since?: Resolver<ResolversTypes['DateTime'], ParentType, ContextType>;
  state?: Resolver<ResolversTypes['LocalAiState'], ParentType, ContextType>;
};

export type MatchAnswerResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['MatchAnswer'] = ResolversParentTypes['MatchAnswer']> = {
  itemId?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  optionId?: Resolver<ResolversTypes['ID'], ParentType, ContextType>;
};

export type MatchesAnswerResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['MatchesAnswer'] = ResolversParentTypes['MatchesAnswer']> = {
  matches?: Resolver<Array<ResolversTypes['MatchAnswer']>, ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
};

export type MatchingItemResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['MatchingItem'] = ResolversParentTypes['MatchingItem']> = {
  itemId?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  text?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
};

export type MatchingQuestionResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['MatchingQuestion'] = ResolversParentTypes['MatchingQuestion']> = {
  id?: Resolver<ResolversTypes['ID'], ParentType, ContextType>;
  items?: Resolver<Array<ResolversTypes['MatchingItem']>, ParentType, ContextType>;
  options?: Resolver<Array<ResolversTypes['QuestionOption']>, ParentType, ContextType>;
  points?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  position?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  reuse?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType>;
  type?: Resolver<ResolversTypes['QuestionType'], ParentType, ContextType>;
  variant?: Resolver<ResolversTypes['MatchingVariant'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
};

export type MediaUploadResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['MediaUpload'] = ResolversParentTypes['MediaUpload']> = {
  objectKey?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  uploadUrl?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
};

export type MembershipResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['Membership'] = ResolversParentTypes['Membership']> = {
  role?: Resolver<ResolversTypes['SiteRole'], ParentType, ContextType>;
  site?: Resolver<ResolversTypes['Site'], ParentType, ContextType>;
};

export type MultipleChoiceQuestionResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['MultipleChoiceQuestion'] = ResolversParentTypes['MultipleChoiceQuestion']> = {
  choose?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  id?: Resolver<ResolversTypes['ID'], ParentType, ContextType>;
  options?: Resolver<Array<ResolversTypes['QuestionOption']>, ParentType, ContextType>;
  points?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  position?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  stem?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  type?: Resolver<ResolversTypes['QuestionType'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
};

export type MutationResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['Mutation'] = ResolversParentTypes['Mutation']> = {
  addDictionaryWordBank?: Resolver<ResolversTypes['WordBankAdded'], ParentType, ContextType, RequireFields<MutationAddDictionaryWordBankArgs, 'siteId'>>;
  addDictionaryWordsFromPublished?: Resolver<ResolversTypes['Int'], ParentType, ContextType, RequireFields<MutationAddDictionaryWordsFromPublishedArgs, 'siteId'>>;
  addLexicalSheet?: Resolver<ResolversTypes['LexicalSheetRead'], ParentType, ContextType, RequireFields<MutationAddLexicalSheetArgs, 'language' | 'localizationId' | 'sheet'>>;
  applyTranslation?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType, RequireFields<MutationApplyTranslationArgs, 'locales' | 'localizationId'>>;
  approveAnalyses?: Resolver<ResolversTypes['Int'], ParentType, ContextType, RequireFields<MutationApproveAnalysesArgs, 'items' | 'localizationId'>>;
  approveAudioTrack?: Resolver<ResolversTypes['AudioTrack'], ParentType, ContextType, RequireFields<MutationApproveAudioTrackArgs, 'id'>>;
  approveChunkTranslations?: Resolver<ResolversTypes['Int'], ParentType, ContextType, RequireFields<MutationApproveChunkTranslationsArgs, 'items' | 'locale' | 'localizationId'>>;
  approveLexicalItems?: Resolver<ResolversTypes['Int'], ParentType, ContextType, RequireFields<MutationApproveLexicalItemsArgs, 'items' | 'localizationId'>>;
  approveQuestionSuggestions?: Resolver<ResolversTypes['EditorialResource'], ParentType, ContextType, RequireFields<MutationApproveQuestionSuggestionsArgs, 'ids' | 'localizationId' | 'lockVersion'>>;
  approveSpeakingSamples?: Resolver<ResolversTypes['SpeakingBankQuestion'], ParentType, ContextType, RequireFields<MutationApproveSpeakingSamplesArgs, 'id' | 'samples' | 'siteId'>>;
  approveTranslations?: Resolver<ResolversTypes['Int'], ParentType, ContextType, RequireFields<MutationApproveTranslationsArgs, 'items' | 'localizationId'>>;
  approveVocabularySuggestions?: Resolver<ResolversTypes['EditorialResource'], ParentType, ContextType, RequireFields<MutationApproveVocabularySuggestionsArgs, 'ids' | 'localizationId' | 'lockVersion'>>;
  approveWritingHints?: Resolver<ResolversTypes['WritingBankQuestion'], ParentType, ContextType, RequireFields<MutationApproveWritingHintsArgs, 'hints' | 'id' | 'locale' | 'siteId'>>;
  approveWritingSamples?: Resolver<ResolversTypes['WritingBankQuestion'], ParentType, ContextType, RequireFields<MutationApproveWritingSamplesArgs, 'id' | 'samples' | 'siteId'>>;
  archiveResource?: Resolver<ResolversTypes['EditorialResource'], ParentType, ContextType, RequireFields<MutationArchiveResourceArgs, 'resourceId'>>;
  autoCreateLesson?: Resolver<ResolversTypes['ID'], ParentType, ContextType, RequireFields<MutationAutoCreateLessonArgs, 'input'>>;
  autoWriteLessonAgain?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType, RequireFields<MutationAutoWriteLessonAgainArgs, 'localizationId'>>;
  batchWritingQuestions?: Resolver<ResolversTypes['WritingBatchResult'], ParentType, ContextType, RequireFields<MutationBatchWritingQuestionsArgs, 'action' | 'ids' | 'siteId'>>;
  buildSpeakingAnswer?: Resolver<ResolversTypes['BuiltSpeakingAnswer'], ParentType, ContextType, RequireFields<MutationBuildSpeakingAnswerArgs, 'ideas' | 'questionId'>>;
  chatTurn?: Resolver<ResolversTypes['ChatTurn'], ParentType, ContextType, RequireFields<MutationChatTurnArgs, 'history' | 'level' | 'topic'>>;
  checkBuiltSentence?: Resolver<ResolversTypes['BuiltSentenceCheck'], ParentType, ContextType, RequireFields<MutationCheckBuiltSentenceArgs, 'prompt' | 'sentence'>>;
  checkWriting?: Resolver<ResolversTypes['WritingCorrection'], ParentType, ContextType, RequireFields<MutationCheckWritingArgs, 'text'>>;
  claimJob?: Resolver<Maybe<ResolversTypes['ClaimedJob']>, ParentType, ContextType, RequireFields<MutationClaimJobArgs, 'types'>>;
  completeJob?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType, RequireFields<MutationCompleteJobArgs, 'claimToken' | 'jobId' | 'result'>>;
  createJobUpload?: Resolver<ResolversTypes['MediaUpload'], ParentType, ContextType, RequireFields<MutationCreateJobUploadArgs, 'claimToken' | 'contentType' | 'jobId'>>;
  createResource?: Resolver<ResolversTypes['EditorialResource'], ParentType, ContextType, RequireFields<MutationCreateResourceArgs, 'input'>>;
  deleteAudioTrack?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType, RequireFields<MutationDeleteAudioTrackArgs, 'id'>>;
  deleteLexicalItems?: Resolver<ResolversTypes['Int'], ParentType, ContextType, RequireFields<MutationDeleteLexicalItemsArgs, 'ids' | 'localizationId'>>;
  deleteResource?: Resolver<ResolversTypes['ID'], ParentType, ContextType, RequireFields<MutationDeleteResourceArgs, 'confirmPublished' | 'resourceId'>>;
  deleteSentencePrompts?: Resolver<ResolversTypes['Int'], ParentType, ContextType, RequireFields<MutationDeleteSentencePromptsArgs, 'ids' | 'siteId'>>;
  deleteSpeakingQuestion?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType, RequireFields<MutationDeleteSpeakingQuestionArgs, 'id' | 'siteId'>>;
  deleteWritingQuestion?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType, RequireFields<MutationDeleteWritingQuestionArgs, 'id' | 'siteId'>>;
  downloadLocalModel?: Resolver<ResolversTypes['LocalAi'], ParentType, ContextType, RequireFields<MutationDownloadLocalModelArgs, 'model' | 'siteId'>>;
  draftAnalysis?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType, RequireFields<MutationDraftAnalysisArgs, 'localizationId' | 'redoDrafts'>>;
  draftChunkTranslations?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType, RequireFields<MutationDraftChunkTranslationsArgs, 'locale' | 'localizationId' | 'redoDrafts'>>;
  failJob?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType, RequireFields<MutationFailJobArgs, 'claimToken' | 'error' | 'jobId' | 'retryable'>>;
  generateSentencePrompts?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType, RequireFields<MutationGenerateSentencePromptsArgs, 'count' | 'level' | 'siteId' | 'topic'>>;
  generateSpeakingQuestions?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType, RequireFields<MutationGenerateSpeakingQuestionsArgs, 'count' | 'level' | 'part' | 'siteId'>>;
  generateSpeakingSamples?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType, RequireFields<MutationGenerateSpeakingSamplesArgs, 'id' | 'siteId'>>;
  generateSpeakingTranslations?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType, RequireFields<MutationGenerateSpeakingTranslationsArgs, 'id' | 'locales' | 'siteId'>>;
  generateSpeakingVoice?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType, RequireFields<MutationGenerateSpeakingVoiceArgs, 'id' | 'siteId' | 'voiceId'>>;
  generateWritingHints?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType, RequireFields<MutationGenerateWritingHintsArgs, 'id' | 'locale' | 'siteId'>>;
  generateWritingQuestions?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType, RequireFields<MutationGenerateWritingQuestionsArgs, 'count' | 'level' | 'siteId'>>;
  generateWritingSamples?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType, RequireFields<MutationGenerateWritingSamplesArgs, 'id' | 'siteId'>>;
  gradePractice?: Resolver<ResolversTypes['PracticeResult'], ParentType, ContextType, RequireFields<MutationGradePracticeArgs, 'input'>>;
  importSpeakingQuestions?: Resolver<ResolversTypes['SpeakingImportResult'], ParentType, ContextType, RequireFields<MutationImportSpeakingQuestionsArgs, 'level' | 'part' | 'questions' | 'siteId'>>;
  linkTranslationChunks?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType, RequireFields<MutationLinkTranslationChunksArgs, 'locale' | 'localizationId' | 'redo'>>;
  makeDictionaryDetails?: Resolver<ResolversTypes['DictionaryDetailsProgress'], ParentType, ContextType, RequireFields<MutationMakeDictionaryDetailsArgs, 'approve' | 'retryFailed' | 'siteId'>>;
  manageLexicalSense?: Resolver<ResolversTypes['EditorialSense'], ParentType, ContextType, RequireFields<MutationManageLexicalSenseArgs, 'input'>>;
  newSentencePrompts?: Resolver<Array<ResolversTypes['SentencePrompt']>, ParentType, ContextType, RequireFields<MutationNewSentencePromptsArgs, 'level'>>;
  newWritingQuestion?: Resolver<ResolversTypes['String'], ParentType, ContextType, RequireFields<MutationNewWritingQuestionArgs, 'level'>>;
  prepareAgain?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType, RequireFields<MutationPrepareAgainArgs, 'localizationId'>>;
  publishLexicalSense?: Resolver<ResolversTypes['EditorialSense'], ParentType, ContextType, RequireFields<MutationPublishLexicalSenseArgs, 'lockVersion' | 'senseId'>>;
  publishNow?: Resolver<ResolversTypes['EditorialResource'], ParentType, ContextType, RequireFields<MutationPublishNowArgs, 'localizationId' | 'lockVersion'>>;
  publishResource?: Resolver<ResolversTypes['EditorialResource'], ParentType, ContextType, RequireFields<MutationPublishResourceArgs, 'localizationId' | 'lockVersion'>>;
  rejectQuestionSuggestions?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType, RequireFields<MutationRejectQuestionSuggestionsArgs, 'ids' | 'localizationId'>>;
  rejectVocabularySuggestions?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType, RequireFields<MutationRejectVocabularySuggestionsArgs, 'ids' | 'localizationId'>>;
  renewJobLease?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType, RequireFields<MutationRenewJobLeaseArgs, 'claimToken' | 'jobId'>>;
  reportWorkerRest?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType, Partial<MutationReportWorkerRestArgs>>;
  requestConversationVoiceover?: Resolver<Array<ResolversTypes['AudioTrack']>, ParentType, ContextType, RequireFields<MutationRequestConversationVoiceoverArgs, 'input'>>;
  requestVoiceovers?: Resolver<Array<ResolversTypes['AudioTrack']>, ParentType, ContextType, RequireFields<MutationRequestVoiceoversArgs, 'localizationId' | 'voiceIds'>>;
  resumeDictionaryVoicing?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType, RequireFields<MutationResumeDictionaryVoicingArgs, 'siteId'>>;
  returnToDraft?: Resolver<ResolversTypes['EditorialResource'], ParentType, ContextType, RequireFields<MutationReturnToDraftArgs, 'localizationId' | 'lockVersion'>>;
  reviewWriting?: Resolver<ResolversTypes['WritingReview'], ParentType, ContextType, RequireFields<MutationReviewWritingArgs, 'text'>>;
  revoiceDictionaryEntries?: Resolver<ResolversTypes['Int'], ParentType, ContextType, RequireFields<MutationRevoiceDictionaryEntriesArgs, 'all' | 'siteId'>>;
  rewriteWriting?: Resolver<ResolversTypes['WritingRewrites'], ParentType, ContextType, RequireFields<MutationRewriteWritingArgs, 'text'>>;
  saveExerciseSets?: Resolver<ResolversTypes['EditorialResource'], ParentType, ContextType, RequireFields<MutationSaveExerciseSetsArgs, 'localizationId' | 'lockVersion' | 'sets'>>;
  setDictionaryVoices?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType, RequireFields<MutationSetDictionaryVoicesArgs, 'siteId' | 'voiceUk' | 'voiceUs'>>;
  setSentencePromptStatus?: Resolver<ResolversTypes['Int'], ParentType, ContextType, RequireFields<MutationSetSentencePromptStatusArgs, 'ids' | 'siteId' | 'status'>>;
  setSpeakingQuestionStatus?: Resolver<ResolversTypes['SpeakingBankQuestion'], ParentType, ContextType, RequireFields<MutationSetSpeakingQuestionStatusArgs, 'id' | 'siteId' | 'status'>>;
  setWritingQuestionStatus?: Resolver<ResolversTypes['WritingBankQuestion'], ParentType, ContextType, RequireFields<MutationSetWritingQuestionStatusArgs, 'id' | 'siteId' | 'status'>>;
  startDraft?: Resolver<ResolversTypes['EditorialResource'], ParentType, ContextType, RequireFields<MutationStartDraftArgs, 'localizationId'>>;
  submitForReview?: Resolver<ResolversTypes['EditorialResource'], ParentType, ContextType, RequireFields<MutationSubmitForReviewArgs, 'localizationId' | 'lockVersion'>>;
  suggestLexicalItems?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType, RequireFields<MutationSuggestLexicalItemsArgs, 'language' | 'localizationId'>>;
  suggestQuestions?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType, RequireFields<MutationSuggestQuestionsArgs, 'localizationId'>>;
  suggestVocabulary?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType, RequireFields<MutationSuggestVocabularyArgs, 'localizationId'>>;
  switchLocalModel?: Resolver<ResolversTypes['LocalAi'], ParentType, ContextType, RequireFields<MutationSwitchLocalModelArgs, 'siteId' | 'slot'>>;
  translateDraft?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType, RequireFields<MutationTranslateDraftArgs, 'locale' | 'localizationId' | 'redoDrafts'>>;
  updateDictionaryEntry?: Resolver<ResolversTypes['DictionaryEntry'], ParentType, ContextType, RequireFields<MutationUpdateDictionaryEntryArgs, 'id' | 'input' | 'siteId'>>;
  updateDraft?: Resolver<ResolversTypes['EditorialResource'], ParentType, ContextType, RequireFields<MutationUpdateDraftArgs, 'input'>>;
  updateSentencePrompt?: Resolver<ResolversTypes['SentenceBankPrompt'], ParentType, ContextType, RequireFields<MutationUpdateSentencePromptArgs, 'answer' | 'id' | 'prompt' | 'siteId' | 'topic'>>;
  updateSpeakingHints?: Resolver<ResolversTypes['SpeakingBankQuestion'], ParentType, ContextType, RequireFields<MutationUpdateSpeakingHintsArgs, 'id' | 'siteId'>>;
  updateSpeakingQuestion?: Resolver<ResolversTypes['SpeakingBankQuestion'], ParentType, ContextType, RequireFields<MutationUpdateSpeakingQuestionArgs, 'id' | 'siteId' | 'text'>>;
  updateSpeakingTranslation?: Resolver<ResolversTypes['SpeakingBankQuestion'], ParentType, ContextType, RequireFields<MutationUpdateSpeakingTranslationArgs, 'id' | 'kind' | 'locale' | 'set' | 'siteId' | 'text'>>;
  updateWritingQuestion?: Resolver<ResolversTypes['WritingBankQuestion'], ParentType, ContextType, RequireFields<MutationUpdateWritingQuestionArgs, 'id' | 'siteId' | 'text'>>;
  writingHints?: Resolver<ResolversTypes['WritingHints'], ParentType, ContextType, RequireFields<MutationWritingHintsArgs, 'language' | 'level' | 'question'>>;
};

export type PageInfoResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['PageInfo'] = ResolversParentTypes['PageInfo']> = {
  endCursor?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  hasNextPage?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType>;
};

export type PracticeResultResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['PracticeResult'] = ResolversParentTypes['PracticeResult']> = {
  exerciseSetId?: Resolver<ResolversTypes['ID'], ParentType, ContextType>;
  maxScore?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  questions?: Resolver<Array<ResolversTypes['QuestionResult']>, ParentType, ContextType>;
  score?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
};

export type PreparationResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['Preparation'] = ResolversParentTypes['Preparation']> = {
  analysed?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  languages?: Resolver<Array<ResolversTypes['PreparationLanguage']>, ParentType, ContextType>;
  locales?: Resolver<Array<ResolversTypes['String']>, ParentType, ContextType>;
  sentences?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  started?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType>;
  startsAt?: Resolver<Maybe<ResolversTypes['DateTime']>, ParentType, ContextType>;
  step?: Resolver<Maybe<ResolversTypes['PreparationStep']>, ParentType, ContextType>;
  stepLocale?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  unsure?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  voiceOverAt?: Resolver<Maybe<ResolversTypes['DateTime']>, ParentType, ContextType>;
  working?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType>;
};

export type PreparationLanguageResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['PreparationLanguage'] = ResolversParentTypes['PreparationLanguage']> = {
  chunkable?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  chunked?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  locale?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  translated?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  usedLanguageModel?: Resolver<Maybe<ResolversTypes['Boolean']>, ParentType, ContextType>;
};

export type PronunciationResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['Pronunciation'] = ResolversParentTypes['Pronunciation']> = {
  accent?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  ipa?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
};

export type PublicChunkResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['PublicChunk'] = ResolversParentTypes['PublicChunk']> = {
  end?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  role?: Resolver<ResolversTypes['SentenceRole'], ParentType, ContextType>;
  start?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  text?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
};

export type PublicChunkTranslationResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['PublicChunkTranslation'] = ResolversParentTypes['PublicChunkTranslation']> = {
  blockId?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  chunks?: Resolver<Array<ResolversTypes['PublicChunk']>, ParentType, ContextType>;
  end?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  locale?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  start?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
};

export type PublicLexicalItemResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['PublicLexicalItem'] = ResolversParentTypes['PublicLexicalItem']> = {
  audioUk?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  audioUs?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  definition?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  examples?: Resolver<Array<ResolversTypes['LexicalItemExample']>, ParentType, ContextType>;
  id?: Resolver<ResolversTypes['ID'], ParentType, ContextType>;
  kind?: Resolver<ResolversTypes['LexicalItemKind'], ParentType, ContextType>;
  languages?: Resolver<Array<ResolversTypes['LexicalItemLanguage']>, ParentType, ContextType>;
  pairedWith?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  partOfSpeech?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  pronunciation?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  question?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  synonyms?: Resolver<Array<ResolversTypes['LexicalItemSynonym']>, ParentType, ContextType>;
  text?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  usage?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
};

export type PublicSentenceAnalysisResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['PublicSentenceAnalysis'] = ResolversParentTypes['PublicSentenceAnalysis']> = {
  blockId?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  clauses?: Resolver<Array<ResolversTypes['SentenceClause']>, ParentType, ContextType>;
  end?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  parts?: Resolver<Array<ResolversTypes['SentencePart']>, ParentType, ContextType>;
  start?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
};

export type PublicSpeakingQuestionResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['PublicSpeakingQuestion'] = ResolversParentTypes['PublicSpeakingQuestion']> = {
  hints?: Resolver<Maybe<ResolversTypes['SpeakingHints']>, ParentType, ContextType>;
  id?: Resolver<ResolversTypes['ID'], ParentType, ContextType>;
  level?: Resolver<ResolversTypes['CefrLevel'], ParentType, ContextType>;
  part?: Resolver<ResolversTypes['SpeakingPart'], ParentType, ContextType>;
  prompts?: Resolver<Array<ResolversTypes['String']>, ParentType, ContextType>;
  samples?: Resolver<Maybe<Array<ResolversTypes['WritingSamples']>>, ParentType, ContextType>;
  text?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  topic?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  translations?: Resolver<Array<ResolversTypes['SpeakingTranslation']>, ParentType, ContextType>;
  voice?: Resolver<Maybe<ResolversTypes['SpeakingVoice']>, ParentType, ContextType>;
};

export type PublicSpeakingQuestionItemResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['PublicSpeakingQuestionItem'] = ResolversParentTypes['PublicSpeakingQuestionItem']> = {
  id?: Resolver<ResolversTypes['ID'], ParentType, ContextType>;
  text?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  topic?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
};

export type PublicTranslationResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['PublicTranslation'] = ResolversParentTypes['PublicTranslation']> = {
  blockId?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  chunkLinks?: Resolver<Array<ResolversTypes['ChunkLink']>, ParentType, ContextType>;
  end?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  locale?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  start?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  text?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
};

export type PublicWritingQuestionResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['PublicWritingQuestion'] = ResolversParentTypes['PublicWritingQuestion']> = {
  hints?: Resolver<Maybe<ResolversTypes['WritingHints']>, ParentType, ContextType>;
  id?: Resolver<ResolversTypes['ID'], ParentType, ContextType>;
  level?: Resolver<ResolversTypes['CefrLevel'], ParentType, ContextType>;
  samples?: Resolver<Maybe<ResolversTypes['WritingSamples']>, ParentType, ContextType>;
  text?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  topic?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
};

export type PublicWritingQuestionItemResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['PublicWritingQuestionItem'] = ResolversParentTypes['PublicWritingQuestionItem']> = {
  id?: Resolver<ResolversTypes['ID'], ParentType, ContextType>;
  text?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  topic?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
};

export type QueryResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['Query'] = ResolversParentTypes['Query']> = {
  dictionaryEntries?: Resolver<Array<ResolversTypes['DictionaryEntry']>, ParentType, ContextType, RequireFields<QueryDictionaryEntriesArgs, 'first' | 'search' | 'siteId'>>;
  dictionaryEntry?: Resolver<Maybe<ResolversTypes['DictionaryCard']>, ParentType, ContextType, RequireFields<QueryDictionaryEntryArgs, 'id'>>;
  dictionaryOverview?: Resolver<ResolversTypes['DictionaryOverview'], ParentType, ContextType, RequireFields<QueryDictionaryOverviewArgs, 'siteId'>>;
  dictionarySearch?: Resolver<Array<ResolversTypes['DictionaryWord']>, ParentType, ContextType, RequireFields<QueryDictionarySearchArgs, 'first' | 'ours' | 'query'>>;
  editorialResource?: Resolver<Maybe<ResolversTypes['EditorialResource']>, ParentType, ContextType, RequireFields<QueryEditorialResourceArgs, 'id'>>;
  editorialResourceCount?: Resolver<ResolversTypes['Int'], ParentType, ContextType, RequireFields<QueryEditorialResourceCountArgs, 'siteId'>>;
  editorialResources?: Resolver<Array<ResolversTypes['EditorialResource']>, ParentType, ContextType, RequireFields<QueryEditorialResourcesArgs, 'first' | 'siteId'>>;
  editorialSense?: Resolver<Maybe<ResolversTypes['EditorialSense']>, ParentType, ContextType, RequireFields<QueryEditorialSenseArgs, 'id'>>;
  editorialSenses?: Resolver<Array<ResolversTypes['EditorialSense']>, ParentType, ContextType, RequireFields<QueryEditorialSensesArgs, 'first' | 'siteId'>>;
  exerciseSet?: Resolver<Maybe<ResolversTypes['ExerciseSet']>, ParentType, ContextType, RequireFields<QueryExerciseSetArgs, 'id'>>;
  health?: Resolver<ResolversTypes['Health'], ParentType, ContextType>;
  lexicalEntryById?: Resolver<Maybe<ResolversTypes['LexicalEntry']>, ParentType, ContextType, RequireFields<QueryLexicalEntryByIdArgs, 'id'>>;
  lexicalSearch?: Resolver<Array<ResolversTypes['LexicalEntry']>, ParentType, ContextType, RequireFields<QueryLexicalSearchArgs, 'first' | 'query'>>;
  localAi?: Resolver<ResolversTypes['LocalAi'], ParentType, ContextType, RequireFields<QueryLocalAiArgs, 'siteId'>>;
  publishedResources?: Resolver<ResolversTypes['ResourceConnection'], ParentType, ContextType, RequireFields<QueryPublishedResourcesArgs, 'first'>>;
  randomSpeakingQuestion?: Resolver<Maybe<ResolversTypes['PublicSpeakingQuestion']>, ParentType, ContextType, RequireFields<QueryRandomSpeakingQuestionArgs, 'level' | 'part'>>;
  randomWritingQuestion?: Resolver<Maybe<ResolversTypes['PublicWritingQuestion']>, ParentType, ContextType, RequireFields<QueryRandomWritingQuestionArgs, 'language' | 'level'>>;
  resourceBySlug?: Resolver<Maybe<ResolversTypes['Resource']>, ParentType, ContextType, RequireFields<QueryResourceBySlugArgs, 'kind' | 'slug'>>;
  sentenceBank?: Resolver<ResolversTypes['SentenceBankOverview'], ParentType, ContextType, RequireFields<QuerySentenceBankArgs, 'siteId'>>;
  slugAvailability?: Resolver<ResolversTypes['SlugAvailability'], ParentType, ContextType, RequireFields<QuerySlugAvailabilityArgs, 'siteId' | 'slug'>>;
  speakingBank?: Resolver<ResolversTypes['SpeakingBankOverview'], ParentType, ContextType, RequireFields<QuerySpeakingBankArgs, 'siteId'>>;
  speakingBankQuestion?: Resolver<Maybe<ResolversTypes['SpeakingBankQuestion']>, ParentType, ContextType, RequireFields<QuerySpeakingBankQuestionArgs, 'id' | 'siteId'>>;
  speakingQuestion?: Resolver<Maybe<ResolversTypes['PublicSpeakingQuestion']>, ParentType, ContextType, RequireFields<QuerySpeakingQuestionArgs, 'id'>>;
  speakingQuestions?: Resolver<Array<ResolversTypes['PublicSpeakingQuestionItem']>, ParentType, ContextType, RequireFields<QuerySpeakingQuestionsArgs, 'level' | 'part'>>;
  topics?: Resolver<Array<ResolversTypes['Topic']>, ParentType, ContextType>;
  viewer?: Resolver<Maybe<ResolversTypes['Viewer']>, ParentType, ContextType>;
  voiceCatalog?: Resolver<ResolversTypes['VoiceCatalog'], ParentType, ContextType, RequireFields<QueryVoiceCatalogArgs, 'siteId'>>;
  writingBank?: Resolver<ResolversTypes['WritingBankOverview'], ParentType, ContextType, RequireFields<QueryWritingBankArgs, 'siteId'>>;
  writingBankQuestion?: Resolver<Maybe<ResolversTypes['WritingBankQuestion']>, ParentType, ContextType, RequireFields<QueryWritingBankQuestionArgs, 'id' | 'siteId'>>;
  writingQuestion?: Resolver<Maybe<ResolversTypes['PublicWritingQuestion']>, ParentType, ContextType, RequireFields<QueryWritingQuestionArgs, 'id' | 'language'>>;
  writingQuestions?: Resolver<Array<ResolversTypes['PublicWritingQuestionItem']>, ParentType, ContextType, RequireFields<QueryWritingQuestionsArgs, 'level'>>;
};

export type QuestionResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['Question'] = ResolversParentTypes['Question']> = {
  __resolveType: TypeResolveFn<'CompletionQuestion' | 'GapFillQuestion' | 'MatchingQuestion' | 'MultipleChoiceQuestion' | 'ShortAnswerQuestion' | 'SingleChoiceQuestion' | 'TrueFalseNotGivenQuestion' | 'YesNoNotGivenQuestion', ParentType, ContextType>;
};

export type QuestionOptionResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['QuestionOption'] = ResolversParentTypes['QuestionOption']> = {
  content?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  id?: Resolver<ResolversTypes['ID'], ParentType, ContextType>;
};

export type QuestionResultResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['QuestionResult'] = ResolversParentTypes['QuestionResult']> = {
  awardedPoints?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  correct?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType>;
  correctAnswer?: Resolver<ResolversTypes['CorrectAnswer'], ParentType, ContextType>;
  explanation?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  maxPoints?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  questionId?: Resolver<ResolversTypes['ID'], ParentType, ContextType>;
};

export type QuestionSuggestionResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['QuestionSuggestion'] = ResolversParentTypes['QuestionSuggestion']> = {
  id?: Resolver<ResolversTypes['ID'], ParentType, ContextType>;
  question?: Resolver<ResolversTypes['ExercisePayload'], ParentType, ContextType>;
  status?: Resolver<ResolversTypes['QuestionSuggestionStatus'], ParentType, ContextType>;
  type?: Resolver<ResolversTypes['QuestionType'], ParentType, ContextType>;
};

export type QuestionSuggestionsResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['QuestionSuggestions'] = ResolversParentTypes['QuestionSuggestions']> = {
  items?: Resolver<Array<ResolversTypes['QuestionSuggestion']>, ParentType, ContextType>;
  state?: Resolver<ResolversTypes['VocabularySuggestionsState'], ParentType, ContextType>;
  usedLanguageModel?: Resolver<Maybe<ResolversTypes['Boolean']>, ParentType, ContextType>;
};

export type ReadingResourceResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['ReadingResource'] = ResolversParentTypes['ReadingResource']> = {
  analysis?: Resolver<Array<ResolversTypes['PublicSentenceAnalysis']>, ParentType, ContextType>;
  audioTracks?: Resolver<Array<ResolversTypes['AudioTrack']>, ParentType, ContextType>;
  body?: Resolver<ResolversTypes['RichText'], ParentType, ContextType>;
  cefrLevel?: Resolver<Maybe<ResolversTypes['CefrLevel']>, ParentType, ContextType>;
  chunkTranslations?: Resolver<Array<ResolversTypes['PublicChunkTranslation']>, ParentType, ContextType>;
  downloads?: Resolver<Array<ResolversTypes['LessonDownload']>, ParentType, ContextType>;
  estimatedReadingSeconds?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  examLabels?: Resolver<Array<ResolversTypes['ExamLabel']>, ParentType, ContextType>;
  exerciseSets?: Resolver<Array<ResolversTypes['ExerciseSet']>, ParentType, ContextType>;
  id?: Resolver<ResolversTypes['ID'], ParentType, ContextType>;
  kind?: Resolver<ResolversTypes['ResourceKind'], ParentType, ContextType>;
  lexicalItems?: Resolver<Array<ResolversTypes['PublicLexicalItem']>, ParentType, ContextType>;
  locale?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  publishedAt?: Resolver<ResolversTypes['DateTime'], ParentType, ContextType>;
  revisionNo?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  slug?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  speakerNames?: Resolver<Maybe<ResolversTypes['SpeakerNames']>, ParentType, ContextType>;
  summary?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  title?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  topics?: Resolver<Array<ResolversTypes['Topic']>, ParentType, ContextType>;
  translations?: Resolver<Array<ResolversTypes['PublicTranslation']>, ParentType, ContextType>;
  vocabulary?: Resolver<Array<ResolversTypes['LexicalSense']>, ParentType, ContextType>;
  vocabularyItems?: Resolver<Array<ResolversTypes['VocabularyItem']>, ParentType, ContextType>;
  wordCount?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  words?: Resolver<Array<ResolversTypes['LessonWord']>, ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
};

export type ResourceResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['Resource'] = ResolversParentTypes['Resource']> = {
  __resolveType: TypeResolveFn<'ArticleResource' | 'LexicalCollectionResource' | 'ListeningResource' | 'ReadingResource', ParentType, ContextType>;
};

export type ResourceConnectionResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['ResourceConnection'] = ResolversParentTypes['ResourceConnection']> = {
  nodes?: Resolver<Array<ResolversTypes['Resource']>, ParentType, ContextType>;
  pageInfo?: Resolver<ResolversTypes['PageInfo'], ParentType, ContextType>;
};

export type RevisionResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['Revision'] = ResolversParentTypes['Revision']> = {
  analysis?: Resolver<ResolversTypes['DraftAnalysis'], ParentType, ContextType>;
  audioTracks?: Resolver<Array<ResolversTypes['AudioTrack']>, ParentType, ContextType>;
  autoWrite?: Resolver<ResolversTypes['VocabularySuggestionsState'], ParentType, ContextType>;
  body?: Resolver<ResolversTypes['RichText'], ParentType, ContextType>;
  cefrLevel?: Resolver<Maybe<ResolversTypes['CefrLevel']>, ParentType, ContextType>;
  checklist?: Resolver<ResolversTypes['LessonChecklist'], ParentType, ContextType>;
  chunkTranslations?: Resolver<ResolversTypes['DraftChunkTranslations'], ParentType, ContextType, RequireFields<RevisionChunkTranslationsArgs, 'locale'>>;
  createdAt?: Resolver<ResolversTypes['DateTime'], ParentType, ContextType>;
  exercises?: Resolver<ResolversTypes['ExercisePayload'], ParentType, ContextType>;
  id?: Resolver<ResolversTypes['ID'], ParentType, ContextType>;
  lexicalItems?: Resolver<Array<ResolversTypes['LexicalItem']>, ParentType, ContextType>;
  lexicalSuggestions?: Resolver<ResolversTypes['LexicalSuggestions'], ParentType, ContextType>;
  lockVersion?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  preparation?: Resolver<ResolversTypes['Preparation'], ParentType, ContextType>;
  publishedAt?: Resolver<Maybe<ResolversTypes['DateTime']>, ParentType, ContextType>;
  questionSuggestions?: Resolver<ResolversTypes['QuestionSuggestions'], ParentType, ContextType>;
  revisionNo?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  speakerNames?: Resolver<Maybe<ResolversTypes['SpeakerNames']>, ParentType, ContextType>;
  status?: Resolver<ResolversTypes['RevisionStatus'], ParentType, ContextType>;
  submittedAt?: Resolver<Maybe<ResolversTypes['DateTime']>, ParentType, ContextType>;
  summary?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  title?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  topics?: Resolver<Array<ResolversTypes['Topic']>, ParentType, ContextType>;
  translationLocales?: Resolver<Array<ResolversTypes['String']>, ParentType, ContextType>;
  translations?: Resolver<ResolversTypes['DraftTranslations'], ParentType, ContextType, RequireFields<RevisionTranslationsArgs, 'locale'>>;
  updatedAt?: Resolver<ResolversTypes['DateTime'], ParentType, ContextType>;
  vocabulary?: Resolver<Array<ResolversTypes['LexicalSense']>, ParentType, ContextType>;
  vocabularyItems?: Resolver<Array<ResolversTypes['VocabularyItem']>, ParentType, ContextType>;
  vocabularySuggestions?: Resolver<ResolversTypes['VocabularySuggestions'], ParentType, ContextType>;
};

export interface RichTextScalarConfig extends GraphQLScalarTypeConfig<ResolversTypes['RichText'], any> {
  name: 'RichText';
}

export type SenseRevisionResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['SenseRevision'] = ResolversParentTypes['SenseRevision']> = {
  cefrLevel?: Resolver<Maybe<ResolversTypes['CefrLevel']>, ParentType, ContextType>;
  definition?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  examples?: Resolver<Array<ResolversTypes['LexicalExample']>, ParentType, ContextType>;
  id?: Resolver<ResolversTypes['ID'], ParentType, ContextType>;
  lockVersion?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  pronunciations?: Resolver<Array<ResolversTypes['Pronunciation']>, ParentType, ContextType>;
  publishedAt?: Resolver<Maybe<ResolversTypes['DateTime']>, ParentType, ContextType>;
  register?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  revisionNo?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  status?: Resolver<ResolversTypes['RevisionStatus'], ParentType, ContextType>;
  translations?: Resolver<Array<ResolversTypes['Translation']>, ParentType, ContextType>;
  usageNote?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
};

export type SentenceAnalysisResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['SentenceAnalysis'] = ResolversParentTypes['SentenceAnalysis']> = {
  autoApproved?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType>;
  clauses?: Resolver<Array<ResolversTypes['SentenceClause']>, ParentType, ContextType>;
  id?: Resolver<ResolversTypes['ID'], ParentType, ContextType>;
  parts?: Resolver<Array<ResolversTypes['SentencePart']>, ParentType, ContextType>;
  status?: Resolver<ResolversTypes['AnalysisStatus'], ParentType, ContextType>;
  unsure?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType>;
};

export type SentenceBankCountResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['SentenceBankCount'] = ResolversParentTypes['SentenceBankCount']> = {
  count?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  level?: Resolver<ResolversTypes['CefrLevel'], ParentType, ContextType>;
  status?: Resolver<ResolversTypes['WritingQuestionStatus'], ParentType, ContextType>;
  topic?: Resolver<ResolversTypes['SentenceTopic'], ParentType, ContextType>;
};

export type SentenceBankOverviewResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['SentenceBankOverview'] = ResolversParentTypes['SentenceBankOverview']> = {
  added?: Resolver<Maybe<ResolversTypes['Int']>, ParentType, ContextType>;
  counts?: Resolver<Array<ResolversTypes['SentenceBankCount']>, ParentType, ContextType>;
  error?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  prompts?: Resolver<Array<ResolversTypes['SentenceBankPrompt']>, ParentType, ContextType>;
  restingUntil?: Resolver<Maybe<ResolversTypes['DateTime']>, ParentType, ContextType>;
  state?: Resolver<ResolversTypes['VocabularySuggestionsState'], ParentType, ContextType>;
};

export type SentenceBankPromptResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['SentenceBankPrompt'] = ResolversParentTypes['SentenceBankPrompt']> = {
  answer?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  createdAt?: Resolver<ResolversTypes['DateTime'], ParentType, ContextType>;
  id?: Resolver<ResolversTypes['ID'], ParentType, ContextType>;
  level?: Resolver<ResolversTypes['CefrLevel'], ParentType, ContextType>;
  prompt?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  status?: Resolver<ResolversTypes['WritingQuestionStatus'], ParentType, ContextType>;
  topic?: Resolver<ResolversTypes['SentenceTopic'], ParentType, ContextType>;
};

export type SentenceClauseResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['SentenceClause'] = ResolversParentTypes['SentenceClause']> = {
  end?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  kind?: Resolver<ResolversTypes['ClauseKind'], ParentType, ContextType>;
  role?: Resolver<Maybe<ResolversTypes['SentenceRole']>, ParentType, ContextType>;
  start?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
};

export type SentencePartResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['SentencePart'] = ResolversParentTypes['SentencePart']> = {
  end?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  role?: Resolver<ResolversTypes['SentenceRole'], ParentType, ContextType>;
  start?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
};

export type SentencePromptResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['SentencePrompt'] = ResolversParentTypes['SentencePrompt']> = {
  answer?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  id?: Resolver<Maybe<ResolversTypes['ID']>, ParentType, ContextType>;
  prompt?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
};

export type SentenceTranslationResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['SentenceTranslation'] = ResolversParentTypes['SentenceTranslation']> = {
  autoApproved?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType>;
  chunkLinks?: Resolver<Array<ResolversTypes['ChunkLink']>, ParentType, ContextType>;
  id?: Resolver<ResolversTypes['ID'], ParentType, ContextType>;
  status?: Resolver<ResolversTypes['TranslationStatus'], ParentType, ContextType>;
  text?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
};

export type ShortAnswerQuestionResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['ShortAnswerQuestion'] = ResolversParentTypes['ShortAnswerQuestion']> = {
  id?: Resolver<ResolversTypes['ID'], ParentType, ContextType>;
  points?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  position?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  question?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  type?: Resolver<ResolversTypes['QuestionType'], ParentType, ContextType>;
  wordLimit?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
};

export type SingleChoiceQuestionResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['SingleChoiceQuestion'] = ResolversParentTypes['SingleChoiceQuestion']> = {
  id?: Resolver<ResolversTypes['ID'], ParentType, ContextType>;
  options?: Resolver<Array<ResolversTypes['QuestionOption']>, ParentType, ContextType>;
  points?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  position?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  stem?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  type?: Resolver<ResolversTypes['QuestionType'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
};

export type SiteResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['Site'] = ResolversParentTypes['Site']> = {
  defaultLocale?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  domain?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  id?: Resolver<ResolversTypes['ID'], ParentType, ContextType>;
  name?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
};

export type SlugAvailabilityResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['SlugAvailability'] = ResolversParentTypes['SlugAvailability']> = {
  available?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType>;
  suggestion?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
};

export type SpeakerNamesResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['SpeakerNames'] = ResolversParentTypes['SpeakerNames']> = {
  host1?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  host2?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
};

export type SpeakingAnswerFixResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['SpeakingAnswerFix'] = ResolversParentTypes['SpeakingAnswerFix']> = {
  from?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  to?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  why?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
};

export type SpeakingBankAutoResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['SpeakingBankAuto'] = ResolversParentTypes['SpeakingBankAuto']> = {
  approve?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType>;
  samples?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType>;
};

export type SpeakingBankCountResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['SpeakingBankCount'] = ResolversParentTypes['SpeakingBankCount']> = {
  count?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  level?: Resolver<ResolversTypes['CefrLevel'], ParentType, ContextType>;
  part?: Resolver<ResolversTypes['SpeakingPart'], ParentType, ContextType>;
  status?: Resolver<ResolversTypes['WritingQuestionStatus'], ParentType, ContextType>;
};

export type SpeakingBankOverviewResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['SpeakingBankOverview'] = ResolversParentTypes['SpeakingBankOverview']> = {
  counts?: Resolver<Array<ResolversTypes['SpeakingBankCount']>, ParentType, ContextType>;
  error?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  questions?: Resolver<Array<ResolversTypes['SpeakingBankQuestion']>, ParentType, ContextType>;
  restingUntil?: Resolver<Maybe<ResolversTypes['DateTime']>, ParentType, ContextType>;
  state?: Resolver<ResolversTypes['VocabularySuggestionsState'], ParentType, ContextType>;
  task?: Resolver<Maybe<ResolversTypes['SpeakingTask']>, ParentType, ContextType>;
};

export type SpeakingBankQuestionResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['SpeakingBankQuestion'] = ResolversParentTypes['SpeakingBankQuestion']> = {
  auto?: Resolver<Maybe<ResolversTypes['SpeakingBankAuto']>, ParentType, ContextType>;
  createdAt?: Resolver<ResolversTypes['DateTime'], ParentType, ContextType>;
  hints?: Resolver<Maybe<ResolversTypes['SpeakingHints']>, ParentType, ContextType>;
  id?: Resolver<ResolversTypes['ID'], ParentType, ContextType>;
  level?: Resolver<ResolversTypes['CefrLevel'], ParentType, ContextType>;
  part?: Resolver<ResolversTypes['SpeakingPart'], ParentType, ContextType>;
  prompts?: Resolver<Array<ResolversTypes['String']>, ParentType, ContextType>;
  samples?: Resolver<Maybe<Array<ResolversTypes['WritingSamples']>>, ParentType, ContextType>;
  samplesState?: Resolver<ResolversTypes['VocabularySuggestionsState'], ParentType, ContextType>;
  samplesStatus?: Resolver<Maybe<ResolversTypes['WritingBankStatus']>, ParentType, ContextType>;
  samplesTask?: Resolver<Maybe<ResolversTypes['SpeakingTask']>, ParentType, ContextType>;
  status?: Resolver<ResolversTypes['WritingQuestionStatus'], ParentType, ContextType>;
  text?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  topic?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  translateState?: Resolver<ResolversTypes['VocabularySuggestionsState'], ParentType, ContextType>;
  translateTask?: Resolver<Maybe<ResolversTypes['SpeakingTask']>, ParentType, ContextType>;
  translations?: Resolver<Array<ResolversTypes['SpeakingTranslation']>, ParentType, ContextType>;
  voice?: Resolver<Maybe<ResolversTypes['SpeakingVoice']>, ParentType, ContextType>;
  voiceState?: Resolver<ResolversTypes['VocabularySuggestionsState'], ParentType, ContextType>;
  voiceTask?: Resolver<Maybe<ResolversTypes['SpeakingTask']>, ParentType, ContextType>;
};

export type SpeakingHintLineResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['SpeakingHintLine'] = ResolversParentTypes['SpeakingHintLine']> = {
  text?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  translation?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
};

export type SpeakingHintStructureResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['SpeakingHintStructure'] = ResolversParentTypes['SpeakingHintStructure']> = {
  example?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  pattern?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  translation?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
};

export type SpeakingHintsResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['SpeakingHints'] = ResolversParentTypes['SpeakingHints']> = {
  ideas?: Resolver<Array<ResolversTypes['String']>, ParentType, ContextType>;
  start?: Resolver<Maybe<ResolversTypes['SpeakingHintLine']>, ParentType, ContextType>;
  structures?: Resolver<Array<ResolversTypes['SpeakingHintStructure']>, ParentType, ContextType>;
  words?: Resolver<Array<ResolversTypes['SpeakingHintLine']>, ParentType, ContextType>;
};

export type SpeakingImportResultResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['SpeakingImportResult'] = ResolversParentTypes['SpeakingImportResult']> = {
  added?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  skipped?: Resolver<Array<ResolversTypes['String']>, ParentType, ContextType>;
};

export type SpeakingTaskResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['SpeakingTask'] = ResolversParentTypes['SpeakingTask']> = {
  ahead?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  attempt?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  done?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  error?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  finishedAt?: Resolver<Maybe<ResolversTypes['DateTime']>, ParentType, ContextType>;
  maxAttempts?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  phase?: Resolver<ResolversTypes['SpeakingTaskPhase'], ParentType, ContextType>;
  queuedAt?: Resolver<ResolversTypes['DateTime'], ParentType, ContextType>;
  startedAt?: Resolver<Maybe<ResolversTypes['DateTime']>, ParentType, ContextType>;
  total?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
};

export type SpeakingTranslationResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['SpeakingTranslation'] = ResolversParentTypes['SpeakingTranslation']> = {
  kind?: Resolver<ResolversTypes['SpeakingAnswerKind'], ParentType, ContextType>;
  locale?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  set?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  stale?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType>;
  text?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
};

export type SpeakingVoiceResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['SpeakingVoice'] = ResolversParentTypes['SpeakingVoice']> = {
  files?: Resolver<Array<ResolversTypes['SpeakingVoiceFile']>, ParentType, ContextType>;
  label?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  voiceId?: Resolver<ResolversTypes['ID'], ParentType, ContextType>;
  voiceName?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
};

export type SpeakingVoiceFileResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['SpeakingVoiceFile'] = ResolversParentTypes['SpeakingVoiceFile']> = {
  durationMs?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  kind?: Resolver<ResolversTypes['SpeakingAnswerKind'], ParentType, ContextType>;
  set?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  stale?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType>;
  url?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
};

export type TextAnswerResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['TextAnswer'] = ResolversParentTypes['TextAnswer']> = {
  text?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
};

export type TextOccurrenceResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['TextOccurrence'] = ResolversParentTypes['TextOccurrence']> = {
  blockId?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  end?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  sentence?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  start?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  text?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
};

export type TextSegmentResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['TextSegment'] = ResolversParentTypes['TextSegment']> = {
  text?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
};

export type TopicResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['Topic'] = ResolversParentTypes['Topic']> = {
  description?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  id?: Resolver<ResolversTypes['ID'], ParentType, ContextType>;
  name?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  slug?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
};

export type TrackSpeakerResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['TrackSpeaker'] = ResolversParentTypes['TrackSpeaker']> = {
  host?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  voiceId?: Resolver<ResolversTypes['ID'], ParentType, ContextType>;
  voiceName?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
};

export type TranslatedTextResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['TranslatedText'] = ResolversParentTypes['TranslatedText']> = {
  text?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  translation?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
};

export type TranslationResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['Translation'] = ResolversParentTypes['Translation']> = {
  locale?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  text?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
};

export type TranslationSentenceResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['TranslationSentence'] = ResolversParentTypes['TranslationSentence']> = {
  blockId?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  end?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  source?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  start?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  translation?: Resolver<Maybe<ResolversTypes['SentenceTranslation']>, ParentType, ContextType>;
};

export type TrueFalseNotGivenQuestionResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['TrueFalseNotGivenQuestion'] = ResolversParentTypes['TrueFalseNotGivenQuestion']> = {
  id?: Resolver<ResolversTypes['ID'], ParentType, ContextType>;
  points?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  position?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  statement?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  type?: Resolver<ResolversTypes['QuestionType'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
};

export type ViewerResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['Viewer'] = ResolversParentTypes['Viewer']> = {
  email?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  id?: Resolver<ResolversTypes['ID'], ParentType, ContextType>;
  memberships?: Resolver<Array<ResolversTypes['Membership']>, ParentType, ContextType>;
  name?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
};

export type VocabularyItemResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['VocabularyItem'] = ResolversParentTypes['VocabularyItem']> = {
  isKey?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType>;
  occurrences?: Resolver<Array<ResolversTypes['TextOccurrence']>, ParentType, ContextType>;
  sense?: Resolver<ResolversTypes['LexicalSense'], ParentType, ContextType>;
};

export type VocabularySuggestionResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['VocabularySuggestion'] = ResolversParentTypes['VocabularySuggestion']> = {
  cefrLevel?: Resolver<Maybe<ResolversTypes['CefrLevel']>, ParentType, ContextType>;
  definition?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  displayForm?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  id?: Resolver<ResolversTypes['ID'], ParentType, ContextType>;
  inWordBank?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType>;
  kind?: Resolver<ResolversTypes['LexicalEntryKind'], ParentType, ContextType>;
  partOfSpeech?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  sentence?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  source?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  status?: Resolver<ResolversTypes['VocabularySuggestionStatus'], ParentType, ContextType>;
  surfaceText?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
};

export type VocabularySuggestionsResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['VocabularySuggestions'] = ResolversParentTypes['VocabularySuggestions']> = {
  items?: Resolver<Array<ResolversTypes['VocabularySuggestion']>, ParentType, ContextType>;
  state?: Resolver<ResolversTypes['VocabularySuggestionsState'], ParentType, ContextType>;
  usedLanguageModel?: Resolver<Maybe<ResolversTypes['Boolean']>, ParentType, ContextType>;
};

export type VoiceResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['Voice'] = ResolversParentTypes['Voice']> = {
  accent?: Resolver<ResolversTypes['VoiceAccent'], ParentType, ContextType>;
  gender?: Resolver<ResolversTypes['VoiceGender'], ParentType, ContextType>;
  id?: Resolver<ResolversTypes['ID'], ParentType, ContextType>;
  name?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  previewUrl?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
};

export type VoiceCatalogResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['VoiceCatalog'] = ResolversParentTypes['VoiceCatalog']> = {
  charactersLimit?: Resolver<Maybe<ResolversTypes['Int']>, ParentType, ContextType>;
  charactersUsed?: Resolver<Maybe<ResolversTypes['Int']>, ParentType, ContextType>;
  provider?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  voices?: Resolver<Array<ResolversTypes['Voice']>, ParentType, ContextType>;
};

export type WordBankAddedResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['WordBankAdded'] = ResolversParentTypes['WordBankAdded']> = {
  added?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  skipped?: Resolver<Array<ResolversTypes['String']>, ParentType, ContextType>;
  updated?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
};

export type WordDetailsResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['WordDetails'] = ResolversParentTypes['WordDetails']> = {
  family?: Resolver<Array<ResolversTypes['WordFamilyMember']>, ParentType, ContextType>;
  meanings?: Resolver<Array<ResolversTypes['WordMeaning']>, ParentType, ContextType>;
  synonyms?: Resolver<Array<ResolversTypes['WordSynonym']>, ParentType, ContextType>;
};

export type WordExampleResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['WordExample'] = ResolversParentTypes['WordExample']> = {
  end?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  start?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  text?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
};

export type WordFamilyMemberResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['WordFamilyMember'] = ResolversParentTypes['WordFamilyMember']> = {
  example?: Resolver<ResolversTypes['WordExample'], ParentType, ContextType>;
  pos?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  word?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
};

export type WordMeaningResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['WordMeaning'] = ResolversParentTypes['WordMeaning']> = {
  definition?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  example?: Resolver<ResolversTypes['WordExample'], ParentType, ContextType>;
};

export type WordSynonymResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['WordSynonym'] = ResolversParentTypes['WordSynonym']> = {
  example?: Resolver<ResolversTypes['WordExample'], ParentType, ContextType>;
  word?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
};

export type WordTimingResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['WordTiming'] = ResolversParentTypes['WordTiming']> = {
  blockId?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  end?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  endMs?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  start?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  startMs?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
};

export type WritingBankAutoResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['WritingBankAuto'] = ResolversParentTypes['WritingBankAuto']> = {
  approve?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType>;
  hintLocales?: Resolver<Array<ResolversTypes['String']>, ParentType, ContextType>;
  samples?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType>;
};

export type WritingBankCountResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['WritingBankCount'] = ResolversParentTypes['WritingBankCount']> = {
  count?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  level?: Resolver<ResolversTypes['CefrLevel'], ParentType, ContextType>;
  status?: Resolver<ResolversTypes['WritingQuestionStatus'], ParentType, ContextType>;
};

export type WritingBankHintsResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['WritingBankHints'] = ResolversParentTypes['WritingBankHints']> = {
  hints?: Resolver<Maybe<ResolversTypes['WritingHints']>, ParentType, ContextType>;
  locale?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  state?: Resolver<ResolversTypes['VocabularySuggestionsState'], ParentType, ContextType>;
  status?: Resolver<Maybe<ResolversTypes['WritingBankStatus']>, ParentType, ContextType>;
};

export type WritingBankItemResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['WritingBankItem'] = ResolversParentTypes['WritingBankItem']> = {
  auto?: Resolver<Maybe<ResolversTypes['WritingBankAuto']>, ParentType, ContextType>;
  createdAt?: Resolver<ResolversTypes['DateTime'], ParentType, ContextType>;
  draftHintLocales?: Resolver<Array<ResolversTypes['String']>, ParentType, ContextType>;
  hintLocales?: Resolver<Array<ResolversTypes['String']>, ParentType, ContextType>;
  id?: Resolver<ResolversTypes['ID'], ParentType, ContextType>;
  level?: Resolver<ResolversTypes['CefrLevel'], ParentType, ContextType>;
  samplesStatus?: Resolver<Maybe<ResolversTypes['WritingBankStatus']>, ParentType, ContextType>;
  similarTo?: Resolver<Maybe<ResolversTypes['WritingSimilarQuestion']>, ParentType, ContextType>;
  status?: Resolver<ResolversTypes['WritingQuestionStatus'], ParentType, ContextType>;
  text?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  topic?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  working?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType>;
};

export type WritingBankMissingResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['WritingBankMissing'] = ResolversParentTypes['WritingBankMissing']> = {
  de?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  fr?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  samples?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  vi?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
};

export type WritingBankOverviewResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['WritingBankOverview'] = ResolversParentTypes['WritingBankOverview']> = {
  counts?: Resolver<Array<ResolversTypes['WritingBankCount']>, ParentType, ContextType>;
  error?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  missing?: Resolver<ResolversTypes['WritingBankMissing'], ParentType, ContextType>;
  questions?: Resolver<Array<ResolversTypes['WritingBankItem']>, ParentType, ContextType>;
  restingUntil?: Resolver<Maybe<ResolversTypes['DateTime']>, ParentType, ContextType>;
  state?: Resolver<ResolversTypes['VocabularySuggestionsState'], ParentType, ContextType>;
};

export type WritingBankQuestionResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['WritingBankQuestion'] = ResolversParentTypes['WritingBankQuestion']> = {
  auto?: Resolver<Maybe<ResolversTypes['WritingBankAuto']>, ParentType, ContextType>;
  createdAt?: Resolver<ResolversTypes['DateTime'], ParentType, ContextType>;
  hints?: Resolver<Array<ResolversTypes['WritingBankHints']>, ParentType, ContextType>;
  id?: Resolver<ResolversTypes['ID'], ParentType, ContextType>;
  level?: Resolver<ResolversTypes['CefrLevel'], ParentType, ContextType>;
  restingUntil?: Resolver<Maybe<ResolversTypes['DateTime']>, ParentType, ContextType>;
  samples?: Resolver<Maybe<ResolversTypes['WritingSamples']>, ParentType, ContextType>;
  samplesState?: Resolver<ResolversTypes['VocabularySuggestionsState'], ParentType, ContextType>;
  samplesStatus?: Resolver<Maybe<ResolversTypes['WritingBankStatus']>, ParentType, ContextType>;
  similarTo?: Resolver<Maybe<ResolversTypes['WritingSimilarQuestion']>, ParentType, ContextType>;
  status?: Resolver<ResolversTypes['WritingQuestionStatus'], ParentType, ContextType>;
  text?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  topic?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
};

export type WritingBatchResultResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['WritingBatchResult'] = ResolversParentTypes['WritingBatchResult']> = {
  changed?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  skipped?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
};

export type WritingCorrectionResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['WritingCorrection'] = ResolversParentTypes['WritingCorrection']> = {
  corrected?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  isCorrect?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType>;
  issues?: Resolver<Array<ResolversTypes['WritingIssue']>, ParentType, ContextType>;
  original?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
};

export type WritingHintsResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['WritingHints'] = ResolversParentTypes['WritingHints']> = {
  ideas?: Resolver<Array<ResolversTypes['String']>, ParentType, ContextType>;
  starter?: Resolver<ResolversTypes['TranslatedText'], ParentType, ContextType>;
  structures?: Resolver<Array<ResolversTypes['WritingStructure']>, ParentType, ContextType>;
  words?: Resolver<Array<ResolversTypes['TranslatedText']>, ParentType, ContextType>;
};

export type WritingIssueResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['WritingIssue'] = ResolversParentTypes['WritingIssue']> = {
  category?: Resolver<ResolversTypes['WritingCategory'], ParentType, ContextType>;
  end?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  explanation?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  fixEnd?: Resolver<Maybe<ResolversTypes['Int']>, ParentType, ContextType>;
  fixStart?: Resolver<Maybe<ResolversTypes['Int']>, ParentType, ContextType>;
  label?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  original?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  start?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  suggestion?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
};

export type WritingRelevanceResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['WritingRelevance'] = ResolversParentTypes['WritingRelevance']> = {
  feedback?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  verdict?: Resolver<ResolversTypes['AnswerVerdict'], ParentType, ContextType>;
};

export type WritingReviewResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['WritingReview'] = ResolversParentTypes['WritingReview']> = {
  comment?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  relevance?: Resolver<Maybe<ResolversTypes['WritingRelevance']>, ParentType, ContextType>;
};

export type WritingRewriteResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['WritingRewrite'] = ResolversParentTypes['WritingRewrite']> = {
  note?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  text?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
};

export type WritingRewritesResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['WritingRewrites'] = ResolversParentTypes['WritingRewrites']> = {
  academic?: Resolver<ResolversTypes['WritingRewrite'], ParentType, ContextType>;
  natural?: Resolver<ResolversTypes['WritingRewrite'], ParentType, ContextType>;
};

export type WritingSampleResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['WritingSample'] = ResolversParentTypes['WritingSample']> = {
  note?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  text?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
};

export type WritingSamplesResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['WritingSamples'] = ResolversParentTypes['WritingSamples']> = {
  academic?: Resolver<ResolversTypes['WritingSample'], ParentType, ContextType>;
  natural?: Resolver<ResolversTypes['WritingSample'], ParentType, ContextType>;
};

export type WritingSimilarQuestionResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['WritingSimilarQuestion'] = ResolversParentTypes['WritingSimilarQuestion']> = {
  id?: Resolver<ResolversTypes['ID'], ParentType, ContextType>;
  similarity?: Resolver<ResolversTypes['Float'], ParentType, ContextType>;
  status?: Resolver<ResolversTypes['WritingQuestionStatus'], ParentType, ContextType>;
  text?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
};

export type WritingStructureResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['WritingStructure'] = ResolversParentTypes['WritingStructure']> = {
  example?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  pattern?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  translation?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
};

export type YesNoNotGivenQuestionResolvers<ContextType = GraphQLContext, ParentType extends ResolversParentTypes['YesNoNotGivenQuestion'] = ResolversParentTypes['YesNoNotGivenQuestion']> = {
  id?: Resolver<ResolversTypes['ID'], ParentType, ContextType>;
  points?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  position?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  statement?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  type?: Resolver<ResolversTypes['QuestionType'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
};

export type Resolvers<ContextType = GraphQLContext> = {
  AnalysisSentence?: AnalysisSentenceResolvers<ContextType>;
  ArticleResource?: ArticleResourceResolvers<ContextType>;
  AudioTrack?: AudioTrackResolvers<ContextType>;
  BuiltSentenceCheck?: BuiltSentenceCheckResolvers<ContextType>;
  BuiltSpeakingAnswer?: BuiltSpeakingAnswerResolvers<ContextType>;
  ChatCorrection?: ChatCorrectionResolvers<ContextType>;
  ChatTurn?: ChatTurnResolvers<ContextType>;
  ChoiceAnswer?: ChoiceAnswerResolvers<ContextType>;
  ChoicesAnswer?: ChoicesAnswerResolvers<ContextType>;
  ChunkLink?: ChunkLinkResolvers<ContextType>;
  ChunkPiece?: ChunkPieceResolvers<ContextType>;
  ChunkSentence?: ChunkSentenceResolvers<ContextType>;
  ClaimedJob?: ClaimedJobResolvers<ContextType>;
  CompletionQuestion?: CompletionQuestionResolvers<ContextType>;
  CorrectAnswer?: CorrectAnswerResolvers<ContextType>;
  DateTime?: GraphQLScalarType;
  DictionaryCard?: DictionaryCardResolvers<ContextType>;
  DictionaryDetailsProgress?: DictionaryDetailsProgressResolvers<ContextType>;
  DictionaryEntry?: DictionaryEntryResolvers<ContextType>;
  DictionaryLesson?: DictionaryLessonResolvers<ContextType>;
  DictionaryOverview?: DictionaryOverviewResolvers<ContextType>;
  DictionaryTranslation?: DictionaryTranslationResolvers<ContextType>;
  DictionaryWord?: DictionaryWordResolvers<ContextType>;
  DraftAnalysis?: DraftAnalysisResolvers<ContextType>;
  DraftChunkTranslations?: DraftChunkTranslationsResolvers<ContextType>;
  DraftTranslations?: DraftTranslationsResolvers<ContextType>;
  EditorialLocalization?: EditorialLocalizationResolvers<ContextType>;
  EditorialResource?: EditorialResourceResolvers<ContextType>;
  EditorialSense?: EditorialSenseResolvers<ContextType>;
  ExamLabel?: ExamLabelResolvers<ContextType>;
  ExercisePayload?: GraphQLScalarType;
  ExerciseSet?: ExerciseSetResolvers<ContextType>;
  GapAnswer?: GapAnswerResolvers<ContextType>;
  GapFillQuestion?: GapFillQuestionResolvers<ContextType>;
  GapFillSegment?: GapFillSegmentResolvers<ContextType>;
  GapSegment?: GapSegmentResolvers<ContextType>;
  GapsAnswer?: GapsAnswerResolvers<ContextType>;
  Health?: HealthResolvers<ContextType>;
  JobPayload?: GraphQLScalarType;
  JudgementAnswer?: JudgementAnswerResolvers<ContextType>;
  LessonChecklist?: LessonChecklistResolvers<ContextType>;
  LessonDownload?: LessonDownloadResolvers<ContextType>;
  LessonWord?: LessonWordResolvers<ContextType>;
  LexicalCollectionResource?: LexicalCollectionResourceResolvers<ContextType>;
  LexicalEntry?: LexicalEntryResolvers<ContextType>;
  LexicalExample?: LexicalExampleResolvers<ContextType>;
  LexicalItem?: LexicalItemResolvers<ContextType>;
  LexicalItemContent?: LexicalItemContentResolvers<ContextType>;
  LexicalItemExample?: LexicalItemExampleResolvers<ContextType>;
  LexicalItemLanguage?: LexicalItemLanguageResolvers<ContextType>;
  LexicalItemNote?: LexicalItemNoteResolvers<ContextType>;
  LexicalItemSynonym?: LexicalItemSynonymResolvers<ContextType>;
  LexicalItemTranslation?: LexicalItemTranslationResolvers<ContextType>;
  LexicalSense?: LexicalSenseResolvers<ContextType>;
  LexicalSheetRead?: LexicalSheetReadResolvers<ContextType>;
  LexicalSuggestions?: LexicalSuggestionsResolvers<ContextType>;
  ListeningResource?: ListeningResourceResolvers<ContextType>;
  LocalAi?: LocalAiResolvers<ContextType>;
  LocalAiModel?: LocalAiModelResolvers<ContextType>;
  LocalAiSlot?: LocalAiSlotResolvers<ContextType>;
  MatchAnswer?: MatchAnswerResolvers<ContextType>;
  MatchesAnswer?: MatchesAnswerResolvers<ContextType>;
  MatchingItem?: MatchingItemResolvers<ContextType>;
  MatchingQuestion?: MatchingQuestionResolvers<ContextType>;
  MediaUpload?: MediaUploadResolvers<ContextType>;
  Membership?: MembershipResolvers<ContextType>;
  MultipleChoiceQuestion?: MultipleChoiceQuestionResolvers<ContextType>;
  Mutation?: MutationResolvers<ContextType>;
  PageInfo?: PageInfoResolvers<ContextType>;
  PracticeResult?: PracticeResultResolvers<ContextType>;
  Preparation?: PreparationResolvers<ContextType>;
  PreparationLanguage?: PreparationLanguageResolvers<ContextType>;
  Pronunciation?: PronunciationResolvers<ContextType>;
  PublicChunk?: PublicChunkResolvers<ContextType>;
  PublicChunkTranslation?: PublicChunkTranslationResolvers<ContextType>;
  PublicLexicalItem?: PublicLexicalItemResolvers<ContextType>;
  PublicSentenceAnalysis?: PublicSentenceAnalysisResolvers<ContextType>;
  PublicSpeakingQuestion?: PublicSpeakingQuestionResolvers<ContextType>;
  PublicSpeakingQuestionItem?: PublicSpeakingQuestionItemResolvers<ContextType>;
  PublicTranslation?: PublicTranslationResolvers<ContextType>;
  PublicWritingQuestion?: PublicWritingQuestionResolvers<ContextType>;
  PublicWritingQuestionItem?: PublicWritingQuestionItemResolvers<ContextType>;
  Query?: QueryResolvers<ContextType>;
  Question?: QuestionResolvers<ContextType>;
  QuestionOption?: QuestionOptionResolvers<ContextType>;
  QuestionResult?: QuestionResultResolvers<ContextType>;
  QuestionSuggestion?: QuestionSuggestionResolvers<ContextType>;
  QuestionSuggestions?: QuestionSuggestionsResolvers<ContextType>;
  ReadingResource?: ReadingResourceResolvers<ContextType>;
  Resource?: ResourceResolvers<ContextType>;
  ResourceConnection?: ResourceConnectionResolvers<ContextType>;
  Revision?: RevisionResolvers<ContextType>;
  RichText?: GraphQLScalarType;
  SenseRevision?: SenseRevisionResolvers<ContextType>;
  SentenceAnalysis?: SentenceAnalysisResolvers<ContextType>;
  SentenceBankCount?: SentenceBankCountResolvers<ContextType>;
  SentenceBankOverview?: SentenceBankOverviewResolvers<ContextType>;
  SentenceBankPrompt?: SentenceBankPromptResolvers<ContextType>;
  SentenceClause?: SentenceClauseResolvers<ContextType>;
  SentencePart?: SentencePartResolvers<ContextType>;
  SentencePrompt?: SentencePromptResolvers<ContextType>;
  SentenceTranslation?: SentenceTranslationResolvers<ContextType>;
  ShortAnswerQuestion?: ShortAnswerQuestionResolvers<ContextType>;
  SingleChoiceQuestion?: SingleChoiceQuestionResolvers<ContextType>;
  Site?: SiteResolvers<ContextType>;
  SlugAvailability?: SlugAvailabilityResolvers<ContextType>;
  SpeakerNames?: SpeakerNamesResolvers<ContextType>;
  SpeakingAnswerFix?: SpeakingAnswerFixResolvers<ContextType>;
  SpeakingBankAuto?: SpeakingBankAutoResolvers<ContextType>;
  SpeakingBankCount?: SpeakingBankCountResolvers<ContextType>;
  SpeakingBankOverview?: SpeakingBankOverviewResolvers<ContextType>;
  SpeakingBankQuestion?: SpeakingBankQuestionResolvers<ContextType>;
  SpeakingHintLine?: SpeakingHintLineResolvers<ContextType>;
  SpeakingHintStructure?: SpeakingHintStructureResolvers<ContextType>;
  SpeakingHints?: SpeakingHintsResolvers<ContextType>;
  SpeakingImportResult?: SpeakingImportResultResolvers<ContextType>;
  SpeakingTask?: SpeakingTaskResolvers<ContextType>;
  SpeakingTranslation?: SpeakingTranslationResolvers<ContextType>;
  SpeakingVoice?: SpeakingVoiceResolvers<ContextType>;
  SpeakingVoiceFile?: SpeakingVoiceFileResolvers<ContextType>;
  TextAnswer?: TextAnswerResolvers<ContextType>;
  TextOccurrence?: TextOccurrenceResolvers<ContextType>;
  TextSegment?: TextSegmentResolvers<ContextType>;
  Topic?: TopicResolvers<ContextType>;
  TrackSpeaker?: TrackSpeakerResolvers<ContextType>;
  TranslatedText?: TranslatedTextResolvers<ContextType>;
  Translation?: TranslationResolvers<ContextType>;
  TranslationSentence?: TranslationSentenceResolvers<ContextType>;
  TrueFalseNotGivenQuestion?: TrueFalseNotGivenQuestionResolvers<ContextType>;
  Viewer?: ViewerResolvers<ContextType>;
  VocabularyItem?: VocabularyItemResolvers<ContextType>;
  VocabularySuggestion?: VocabularySuggestionResolvers<ContextType>;
  VocabularySuggestions?: VocabularySuggestionsResolvers<ContextType>;
  Voice?: VoiceResolvers<ContextType>;
  VoiceCatalog?: VoiceCatalogResolvers<ContextType>;
  WordBankAdded?: WordBankAddedResolvers<ContextType>;
  WordDetails?: WordDetailsResolvers<ContextType>;
  WordExample?: WordExampleResolvers<ContextType>;
  WordFamilyMember?: WordFamilyMemberResolvers<ContextType>;
  WordMeaning?: WordMeaningResolvers<ContextType>;
  WordSynonym?: WordSynonymResolvers<ContextType>;
  WordTiming?: WordTimingResolvers<ContextType>;
  WritingBankAuto?: WritingBankAutoResolvers<ContextType>;
  WritingBankCount?: WritingBankCountResolvers<ContextType>;
  WritingBankHints?: WritingBankHintsResolvers<ContextType>;
  WritingBankItem?: WritingBankItemResolvers<ContextType>;
  WritingBankMissing?: WritingBankMissingResolvers<ContextType>;
  WritingBankOverview?: WritingBankOverviewResolvers<ContextType>;
  WritingBankQuestion?: WritingBankQuestionResolvers<ContextType>;
  WritingBatchResult?: WritingBatchResultResolvers<ContextType>;
  WritingCorrection?: WritingCorrectionResolvers<ContextType>;
  WritingHints?: WritingHintsResolvers<ContextType>;
  WritingIssue?: WritingIssueResolvers<ContextType>;
  WritingRelevance?: WritingRelevanceResolvers<ContextType>;
  WritingReview?: WritingReviewResolvers<ContextType>;
  WritingRewrite?: WritingRewriteResolvers<ContextType>;
  WritingRewrites?: WritingRewritesResolvers<ContextType>;
  WritingSample?: WritingSampleResolvers<ContextType>;
  WritingSamples?: WritingSamplesResolvers<ContextType>;
  WritingSimilarQuestion?: WritingSimilarQuestionResolvers<ContextType>;
  WritingStructure?: WritingStructureResolvers<ContextType>;
  YesNoNotGivenQuestion?: YesNoNotGivenQuestionResolvers<ContextType>;
};

