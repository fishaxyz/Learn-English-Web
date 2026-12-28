"""Claimed jobs and what to do with them. The worker reads and writes only through the API (AGENTS.md §3)."""

import contextlib
import hashlib
import logging
import time
from collections.abc import Callable
from datetime import UTC, datetime
from typing import Any, Literal, Protocol
from urllib.parse import urlsplit, urlunsplit

import httpx
from pydantic import BaseModel, Field, ValidationError

from .analysis.sentences import analyse_sentences
from .dictionary.details import fake_details, make_details
from .dictionary.translate import fake_word_translations, translate_words
from .dictionary.words import lesson_phrases, lesson_words
from .graphql_client import GraphQLResponseError, GraphQLTransportError
from .lessons.write import WritingError, fake_lesson, result_of, write_lesson
from .lexicon.suggest import fake_items, suggest_items
from .questions.draft import draft_questions
from .speaking.bank import FakeSpeakingWriter, SpeakingError, SpeakingWriter
from .speaking.bank import make_one_set as make_one_speaking_set
from .speaking.bank import make_questions as make_speaking_questions
from .speaking.bank import make_samples as make_speaking_samples
from .speaking.bank import make_translations as make_speaking_translations
from .translations.chunk_links import fake_chunk_links, link_chunks
from .translations.chunks import fake_chunks, translate_chunks
from .translations.translate import fake_translate, translate
from .tts.alignment import Block, WordTiming, turn_timings, word_timings
from .tts.providers import ProviderError, Speech, SpeechProvider, join_audio
from .vocab.llm import LanguageModel
from .vocab.suggest import suggest
from .writing.bank import make_hints, make_questions, make_samples
from .writing.build_sentence import BuildPromptError, FakePromptMaker, LlmPromptMaker, PromptMaker
from .writing.correctors import Corrector, CorrectorError, FakeCorrector, LlmCorrector

CLAIM = "mutation Claim($types: [String!]!) { claimJob(types: $types) { id type payload claimToken attempt } }"
UPLOAD = """mutation Upload($job: ID!, $token: String!, $type: String!) {
  createJobUpload(jobId: $job, claimToken: $token, contentType: $type) { objectKey uploadUrl } }"""
COMPLETE = """mutation Complete($job: ID!, $token: String!, $result: JobPayload!) {
  completeJob(jobId: $job, claimToken: $token, result: $result) }"""
FAIL = """mutation Fail($job: ID!, $token: String!, $error: String!, $retryable: Boolean!) {
  failJob(jobId: $job, claimToken: $token, error: $error, retryable: $retryable) }"""

RENEW = """mutation Renew($job: ID!, $token: String!) { renewJobLease(jobId: $job, claimToken: $token) }"""
# The same, saying how far a job has got (`done` of `total` steps) for admins watching it.
PROGRESS = """mutation Progress($job: ID!, $token: String!, $done: Int!, $total: Int!) {
  renewJobLease(jobId: $job, claimToken: $token, done: $done, total: $total) }"""
RESTING = """mutation Resting($until: DateTime) { reportWorkerRest(until: $until) }"""

JOB_TYPES = [
    "tts.generate",
    "vocab.suggest",
    "questions.suggest",
    "translations.translate",
    "translations.chunks",
    "translations.chunklinks",
    "dictionary.words",
    "dictionary.translate",
    "dictionary.voice",
    "dictionary.details",
    "analysis.draft",
    "writing.questions",
    "writing.hints",
    "writing.samples",
    "writing.sentences",
    "lessons.write",
    "lexicon.suggest",
    "speaking.questions",
    "speaking.samples",
    "speaking.voice",
    "speaking.translate",
]


# The jobs that run the local language model: these come in bursts with rests between them (ADR 0028).
AI_TYPES = frozenset(
    {
        "vocab.suggest",
        "questions.suggest",
        "translations.translate",
        "translations.chunks",
        "translations.chunklinks",
        "dictionary.translate",
        "dictionary.details",
        "writing.questions",
        "writing.hints",
        "writing.samples",
        "writing.sentences",
        "lessons.write",
        "lexicon.suggest",
        "speaking.questions",
        "speaking.samples",
        "speaking.translate",
    }
)
# While resting, it says so again this often, in case the API restarted and forgot.
REST_REPORT_SECONDS = 60.0


class Executor(Protocol):
    def execute(self, query: str, variables: dict[str, object] | None = None) -> dict[str, Any]: ...


class TtsPayload(BaseModel):
    """What the API asks for: one voice reading one text (validated here too, AGENTS.md §5.4)."""

    mode: Literal["single"] = "single"
    trackId: str
    voiceId: str = Field(min_length=1, max_length=100)
    modelId: str | None = Field(default=None, max_length=100)
    text: str = Field(min_length=1, max_length=10_000)
    blocks: list[Block]


class Turn(BaseModel):
    voiceId: str = Field(min_length=1, max_length=100)
    text: str = Field(min_length=1, max_length=5_000)
    blockId: str
    offset: int = Field(ge=0)


class ConversationPayload(BaseModel):
    """Two hosts taking turns: each turn read by its host's voice, all in one audio file."""

    mode: Literal["conversation"]
    trackId: str
    modelId: str = Field(min_length=1, max_length=100)
    maxPartCharacters: int = Field(default=2_000, ge=100, le=5_000)
    turns: list[Turn] = Field(min_length=1, max_length=1_000)


def parts_of(turns: list[Turn], limit: int) -> list[list[Turn]]:
    """Consecutive turns grouped so each request stays under the provider's limit (a turn is never split)."""
    parts: list[list[Turn]] = []
    size = 0
    for turn in turns:
        if parts and size + len(turn.text) <= limit:
            parts[-1].append(turn)
            size += len(turn.text)
        else:
            parts.append([turn])
            size = len(turn.text)
    return parts


class VocabPayload(BaseModel):
    """A script to find vocabulary in: its blocks' text, and the learners' level."""

    revisionId: str
    textHash: str
    level: Literal["A1", "A2", "B1", "B2", "C1", "C2"] | None = None
    blocks: list[dict[str, str]] = Field(max_length=500)


class LexiconPayload(BaseModel):
    """A saved script to suggest lexical items from (ADR 0031), and what the lesson already has."""

    revisionId: str
    language: Literal["vi", "fr", "de"]
    level: Literal["A1", "A2", "B1", "B2", "C1", "C2"] | None = None
    blocks: list[dict[str, str]] = Field(max_length=500)
    avoid: list[str] = Field(default_factory=list, max_length=200)


class Sentence(BaseModel):
    start: int = Field(ge=0)
    end: int = Field(gt=0)
    text: str = Field(min_length=1, max_length=5_000)


class Paragraph(BaseModel):
    blockId: str = Field(min_length=1, max_length=200)
    sentences: list[Sentence] = Field(max_length=500)


class TranslatePayload(BaseModel):
    """Sentences to translate (with their paragraphs, for context) and the language."""

    revisionId: str
    locale: Literal["vi", "fr", "de"]
    textHash: str
    paragraphs: list[Paragraph] = Field(max_length=500)


class ChunkPiece(BaseModel):
    start: int = Field(ge=0)
    end: int = Field(ge=1)
    role: Literal["S", "V", "O", "C", "A"]
    source: str = Field(min_length=1, max_length=2000)


class ChunkSentence(BaseModel):
    blockId: str = Field(min_length=1, max_length=200)
    start: int = Field(ge=0)
    text: str = Field(min_length=1, max_length=4000)
    translation: str | None = Field(default=None, max_length=4000)
    chunks: list[ChunkPiece] = Field(max_length=100)


class ChunksPayload(BaseModel):
    """Analysed sentences whose chunks to translate one by one (ADR 0021)."""

    revisionId: str
    locale: Literal["vi", "fr", "de"]
    sentences: list[ChunkSentence] = Field(max_length=5000)


class LinkChunk(BaseModel):
    start: int = Field(ge=0)
    end: int = Field(ge=1)
    source: str = Field(min_length=1, max_length=2000)


class LinkItem(BaseModel):
    id: str
    source: str = Field(min_length=1, max_length=4000)
    text: str = Field(min_length=1, max_length=4000)
    chunks: list[LinkChunk] = Field(max_length=100)


class ChunkLinksPayload(BaseModel):
    """Translations and their sentences' chunks, to find each chunk's piece of the translation (ADR 0022)."""

    revisionId: str
    locale: Literal["vi", "fr", "de"]
    items: list[LinkItem] = Field(max_length=2000)


class TextBlock(BaseModel):
    blockId: str = Field(min_length=1, max_length=200)
    text: str = Field(max_length=100_000)


class AnalysisSentence(BaseModel):
    blockId: str = Field(min_length=1, max_length=200)
    start: int = Field(ge=0)
    text: str = Field(min_length=1, max_length=4000)


class AnalysisPayload(BaseModel):
    """A draft's sentences, to draft their parts and clauses for Analysis Mode (ADR 0019)."""

    revisionId: str
    sentences: list[AnalysisSentence] = Field(max_length=5000)


class DictionaryWordsPayload(BaseModel):
    """A published lesson's text, to find its words (ADR 0014)."""

    revisionId: str
    blocks: list[TextBlock] = Field(max_length=2000)


class DictionaryWord(BaseModel):
    entryId: str
    word: str = Field(min_length=1, max_length=100)
    pos: str = Field(max_length=20)
    definition: str | None = Field(default=None, max_length=1000)


class DictionaryTranslatePayload(BaseModel):
    """Dictionary words without Vietnamese, for the local language model to draft."""

    language: Literal["vi"]
    items: list[DictionaryWord] = Field(max_length=200)


class DictionaryDetailsWord(BaseModel):
    """A dictionary word and its candidates from Wiktionary (ADR 0044)."""

    entryId: str
    word: str = Field(min_length=1, max_length=100)
    pos: str = Field(max_length=20)
    meanings: list[str] = Field(max_length=8)
    synonyms: list[str] = Field(max_length=30)
    family: list[str] = Field(max_length=30)


class DictionaryDetailsPayload(BaseModel):
    """Words without details: their meanings, word family and synonyms, each with an example."""

    items: list[DictionaryDetailsWord] = Field(max_length=20)


class DictionaryVoice(BaseModel):
    """A word, or a Lexical Vocabulary phrase (a structure says its example sentence), in one voice."""

    entryId: str
    word: str = Field(min_length=1, max_length=600)
    accent: Literal["uk", "us"]
    voiceId: str = Field(min_length=1, max_length=100)


class DictionaryVoicePayload(BaseModel):
    """Words to say, each in one voice; voicing stops at `stopAt` of the month's characters."""

    modelId: str = Field(min_length=1, max_length=100)
    stopAt: float = Field(gt=0, le=1)
    items: list[DictionaryVoice] = Field(max_length=200)


BankLevel = Literal["A2", "B1", "B2", "C1"]


class BankQuestionsPayload(BaseModel):
    """New questions for the writing bank (ADR 0027), and the bank's latest ones to avoid."""

    level: BankLevel
    count: int = Field(ge=1, le=10)
    topic: str | None = Field(default=None, max_length=60)
    # Every question the level has (oldest first): the model is shown the latest, all are checked for repeats.
    avoid: list[str] = Field(default_factory=list, max_length=2000)


class SentencePromptsPayload(BaseModel):
    """New "build a sentence" prompts for the sentence bank (ADR 0048), and the level's prompts to avoid."""

    level: Literal["A1", "A2", "B1", "B2", "C1", "C2"]
    topic: Literal["daily-life", "work", "travel", "food", "study", "health", "shopping"]
    count: int = Field(ge=1, le=20)
    avoid: list[str] = Field(default_factory=list, max_length=5000)


class BankHintsPayload(BaseModel):
    questionId: str
    question: str = Field(min_length=1, max_length=300)
    level: BankLevel
    locale: Literal["vi", "fr", "de"]


class BankSamplesPayload(BaseModel):
    questionId: str
    question: str = Field(min_length=1, max_length=300)
    level: BankLevel


class SpeakingQuestionsPayload(BaseModel):
    """New questions for the speaking bank (ADR 0042), and the level and part's questions to avoid."""

    level: BankLevel
    part: Literal[1, 2, 3]
    count: int = Field(ge=1, le=10)
    topic: str | None = Field(default=None, max_length=60)
    avoid: list[str] = Field(default_factory=list, max_length=2000)


class SpeakingSamplesPayload(BaseModel):
    questionId: str
    question: str = Field(min_length=1, max_length=300)
    prompts: list[str] = Field(default_factory=list, max_length=5)
    level: BankLevel
    part: Literal[1, 2, 3]
    # How many different sets of sample answers to write (ADR 0042, update).
    sets: int = Field(default=3, ge=1, le=3)
    # Only this set (0-based) written again, different from the other sets' answers (`earlier`).
    set: int | None = Field(default=None, ge=0, le=2)
    earlier: list[str] = Field(default_factory=list, max_length=6)


class SpeakingTranslateItem(BaseModel):
    set: int = Field(ge=0, le=2)
    kind: Literal["natural", "academic"]
    text: str = Field(min_length=1, max_length=3000)


class SpeakingTranslatePayload(BaseModel):
    """A speaking question's sample answers to translate (ADR 0042), into vi, fr or de."""

    questionId: str
    locales: list[Literal["vi", "fr", "de"]] = Field(min_length=1, max_length=3)
    items: list[SpeakingTranslateItem] = Field(min_length=1, max_length=6)


class SpeakingVoiceItem(BaseModel):
    set: int = Field(ge=0, le=2)
    kind: Literal["natural", "academic"]
    text: str = Field(min_length=1, max_length=3000)


class SpeakingVoicePayload(BaseModel):
    """A speaking question's sample answers to read aloud in one voice (ADR 0042)."""

    questionId: str
    voiceId: str = Field(min_length=1, max_length=100)
    modelId: str | None = Field(default=None, max_length=100)
    items: list[SpeakingVoiceItem] = Field(min_length=1, max_length=6)


class LessonWritePayload(BaseModel):
    """A reading lesson to write (ADR 0029): what about, for whom, how long, and titles to avoid."""

    revisionId: str
    topic: str | None = Field(default=None, max_length=80)
    level: Literal["A2", "B1", "B2", "C1"]
    words: Literal[400, 600, 800]
    examStyle: bool = False
    avoid: list[str] = Field(default_factory=list, max_length=60)


class Claimed(BaseModel):
    id: str
    type: str
    payload: dict[str, Any]
    claimToken: str
    attempt: int


class JobRunner:
    def __init__(
        self,
        client: Executor,
        provider: SpeechProvider,
        log: logging.Logger,
        upload_origin: str | None = None,
        upload_transport: httpx.BaseTransport | None = None,
        language_model: LanguageModel | None = None,
        chunk_language_model: LanguageModel | None = None,
        fake_translations: bool = False,
        ai_chunk: int = 0,
        ai_rest_seconds: float = 300.0,
        clock: Callable[[], float] = time.monotonic,
        wall: Callable[[], float] = time.time,
    ) -> None:
        # Rests for the local AI (ADR 0028): after `ai_chunk` AI jobs in a row, only other jobs for `ai_rest_seconds`.
        self._ai_chunk = ai_chunk
        self._ai_rest_seconds = ai_rest_seconds
        self._clock = clock
        self._wall = wall
        self._ai_run = 0
        self._rest_until: float | None = None
        self._rest_reported = 0.0
        self._fake_translations = fake_translations
        self._fake_corrector: FakeCorrector | None = None
        self._client = client
        self._provider = provider
        self._model = language_model
        # Chunk-by-chunk translations and chunk links have their own model, Qwen3-4B-Instruct, and only it (ADR 0038).
        self._chunk_model = chunk_language_model
        self._log = log
        self._upload_origin = upload_origin
        self._http = httpx.Client(timeout=120.0, transport=upload_transport)

    @property
    def resting(self) -> bool:
        return self._rest_until is not None

    def _report_rest(self, until: float | None) -> None:
        """Tells the API when the AI carries on (or that it's back), for the dashboard. Never fails a job."""
        self._rest_reported = self._clock()
        when = None if until is None else datetime.fromtimestamp(until, tz=UTC).isoformat()
        with contextlib.suppress(GraphQLTransportError, GraphQLResponseError):
            self._client.execute(RESTING, {"until": when})

    def _after(self, job_type: str) -> None:
        """Counts an AI job; the chunk's last one starts a rest."""
        if job_type not in AI_TYPES or not self._ai_chunk:
            return
        self._ai_run += 1
        if self._ai_run < self._ai_chunk:
            return
        self._ai_run = 0
        self._rest_until = self._clock() + self._ai_rest_seconds
        self._log.info("resting the local AI", extra={"seconds": self._ai_rest_seconds})
        self._report_rest(self._wall() + self._ai_rest_seconds)

    def run_next(self) -> bool:
        """Claims and runs one job. Returns whether there was one."""
        now = self._clock()
        if self._rest_until is not None:
            if now >= self._rest_until:
                self._rest_until = None
                self._log.info("the local AI is back")
                self._report_rest(None)
            elif now - self._rest_reported >= REST_REPORT_SECONDS:
                self._report_rest(self._wall() + (self._rest_until - now))
        # While resting, only jobs that don't use the local AI (voice-overs, finding words…).
        types = [t for t in JOB_TYPES if t not in AI_TYPES] if self.resting else JOB_TYPES
        data = self._client.execute(CLAIM, {"types": types})
        if not data.get("claimJob"):
            if not self.resting:
                self._ai_run = 0  # nothing waiting: the next burst starts afresh
            return False
        job = Claimed.model_validate(data["claimJob"])
        log = {"job": job.id, "type": job.type, "attempt": job.attempt}
        self._log.info("job claimed", extra=log)
        try:
            if job.type == "vocab.suggest":
                self._vocabulary(job)
            elif job.type == "questions.suggest":
                self._questions(job)
            elif job.type == "lexicon.suggest":
                self._lexicon(job)
            elif job.type == "translations.translate":
                self._translate(job)
            elif job.type == "translations.chunks":
                self._chunks(job)
            elif job.type == "translations.chunklinks":
                self._chunk_links(job)
            elif job.type == "tts.generate":
                self._tts(job)
            elif job.type == "dictionary.words":
                self._dictionary_words(job)
            elif job.type == "dictionary.translate":
                self._dictionary_translate(job)
            elif job.type == "dictionary.voice":
                self._dictionary_voice(job)
            elif job.type == "dictionary.details":
                self._dictionary_details(job)
            elif job.type == "analysis.draft":
                self._analysis(job)
            elif job.type.startswith("writing."):
                self._writing_bank(job)
            elif job.type == "speaking.voice":
                self._speaking_voice(job)
            elif job.type.startswith("speaking."):
                self._speaking(job)
            elif job.type == "lessons.write":
                self._lesson(job)
            else:
                raise ProviderError(f"unknown job type {job.type}", retryable=False)
            self._log.info("job done", extra=log)
        except ProviderError as error:
            self._fail(job, str(error), error.retryable)
        except ValidationError:
            self._fail(job, "invalid job payload", retryable=False)
        except (GraphQLTransportError, GraphQLResponseError, httpx.HTTPError) as error:
            self._fail(job, f"api: {type(error).__name__}", retryable=True)
        self._after(job.type)
        return True

    def _corrector(self) -> Corrector:
        """The writing bank's AI: the fixed fake for browser tests, otherwise the local language model."""
        if self._fake_translations:
            if self._fake_corrector is None:
                self._fake_corrector = FakeCorrector()
            return self._fake_corrector
        if self._model is None:
            raise ProviderError("the local language model isn't set up (LLM_BASE_URL)", retryable=False)
        return LlmCorrector(self._model)

    def _writing_bank(self, job: Claimed) -> None:
        def renew() -> None:
            self._client.execute(RENEW, {"job": job.id, "token": job.claimToken})

        if job.type == "writing.sentences":
            self._sentence_prompts(job, renew)
            return
        corrector = self._corrector()
        result: dict[str, object]
        try:
            if job.type == "writing.questions":
                q = BankQuestionsPayload.model_validate(job.payload)
                made = make_questions(corrector, q.level, q.count, q.topic, q.avoid, keep_alive=renew)
                result = {"ai": not self._fake_translations, "questions": made}
            elif job.type == "writing.hints":
                h = BankHintsPayload.model_validate(job.payload)
                result = make_hints(corrector, h.question, h.level, h.locale)
            elif job.type == "writing.samples":
                s = BankSamplesPayload.model_validate(job.payload)
                result = make_samples(corrector, s.question, s.level)
            else:
                raise ProviderError(f"unknown job type {job.type}", retryable=False)
        except CorrectorError as error:
            raise ProviderError(f"language model: {error}", retryable=True) from None
        self._client.execute(COMPLETE, {"job": job.id, "token": job.claimToken, "result": result})

    def _sentence_prompts(self, job: Claimed, renew: Callable[[], None]) -> None:
        """The sentence bank (ADR 0048): the main model writes the prompts, in the background for an admin to check."""
        payload = SentencePromptsPayload.model_validate(job.payload)
        maker: PromptMaker
        if self._fake_translations:
            maker = FakePromptMaker()
        elif self._model is None:
            raise ProviderError("the local language model isn't set up (LLM_BASE_URL)", retryable=False)
        else:
            maker = LlmPromptMaker(self._model)
        try:
            made = maker.make(payload.level, payload.topic, payload.count, payload.avoid, keep_alive=renew)
        except BuildPromptError as error:
            raise ProviderError(f"language model: {error}", retryable=True) from None
        result = {"ai": not self._fake_translations, "prompts": [p.result() for p in made]}
        self._client.execute(COMPLETE, {"job": job.id, "token": job.claimToken, "result": result})

    def _speaking(self, job: Claimed) -> None:
        """
        The speaking bank (ADR 0042): the main model (Qwen3-14B, LLM_BASE_URL) writes the questions and sample
        answers and translates them. Between steps it reports how far it has got, for the CMS to show.
        """

        def renew(done: int, total: int) -> None:
            self._client.execute(PROGRESS, {"job": job.id, "token": job.claimToken, "done": done, "total": total})

        writer: SpeakingWriter | FakeSpeakingWriter
        if self._fake_translations:
            writer = FakeSpeakingWriter()
        elif self._model is None:
            raise ProviderError("Qwen3-14B (LLM_BASE_URL) isn't set up", retryable=False)
        else:
            writer = SpeakingWriter(self._model)
        result: dict[str, object]
        try:
            if job.type == "speaking.questions":
                q = SpeakingQuestionsPayload.model_validate(job.payload)
                made = make_speaking_questions(writer, q.level, q.part, q.count, q.topic, q.avoid, keep_alive=renew)
                result = {"ai": not self._fake_translations, "questions": made}
            elif job.type == "speaking.translate":
                t = SpeakingTranslatePayload.model_validate(job.payload)
                items = [(i.set, i.kind, i.text) for i in t.items]
                made_items = make_speaking_translations(writer, items, t.locales, keep_alive=renew)
                result = {"ai": not self._fake_translations, "items": made_items}
            elif job.type == "speaking.samples":
                s = SpeakingSamplesPayload.model_validate(job.payload)
                if s.set is not None:
                    result = make_one_speaking_set(writer, s.question, s.prompts, s.level, s.part, s.set, s.earlier)
                else:
                    result = make_speaking_samples(
                        writer, s.question, s.prompts, s.level, s.part, s.sets, keep_alive=renew
                    )
            else:
                raise ProviderError(f"unknown job type {job.type}", retryable=False)
        except SpeakingError as error:
            raise ProviderError(f"language model: {error}", retryable=True) from None
        self._client.execute(COMPLETE, {"job": job.id, "token": job.claimToken, "result": result})

    def _lesson(self, job: Claimed) -> None:
        payload = LessonWritePayload.model_validate(job.payload)
        if self._fake_translations:
            written = fake_lesson(payload.topic, payload.level, payload.words)
            self._client.execute(
                COMPLETE, {"job": job.id, "token": job.claimToken, "result": result_of(written, ai=False)}
            )
            return
        if self._model is None:
            raise ProviderError("the local language model isn't set up (LLM_BASE_URL)", retryable=False)

        def renew() -> None:
            self._client.execute(RENEW, {"job": job.id, "token": job.claimToken})

        try:
            written = write_lesson(
                self._model,
                payload.topic,
                payload.level,
                payload.words,
                payload.examStyle,
                payload.avoid,
                self._log,
                keep_alive=renew,
            )
        except WritingError as error:
            raise ProviderError(f"language model: {error}", retryable=True) from None
        self._client.execute(COMPLETE, {"job": job.id, "token": job.claimToken, "result": result_of(written, ai=True)})

    def _fail(self, job: Claimed, error: str, retryable: bool) -> None:
        self._log.warning("job failed", extra={"job": job.id, "retryable": retryable, "reason": error})
        # If even this fails, the lease runs out and the job is claimed again.
        with contextlib.suppress(GraphQLTransportError, GraphQLResponseError):
            self._client.execute(FAIL, {"job": job.id, "token": job.claimToken, "error": error, "retryable": retryable})

    def _upload_url(self, url: str) -> str:
        if not self._upload_origin:
            return url
        u, o = urlsplit(url), urlsplit(self._upload_origin)
        return urlunsplit((o.scheme, o.netloc, u.path, u.query, ""))

    def _vocabulary(self, job: Claimed) -> None:
        payload = VocabPayload.model_validate(job.payload)

        # The language model is slow on a CPU: keep the job claimed between paragraphs.
        def renew() -> None:
            self._client.execute(RENEW, {"job": job.id, "token": job.claimToken})

        result = suggest(payload.blocks, payload.level, self._model, self._log, keep_alive=renew)
        self._client.execute(COMPLETE, {"job": job.id, "token": job.claimToken, "result": result})

    def _questions(self, job: Claimed) -> None:
        payload = VocabPayload.model_validate(job.payload)

        def renew() -> None:
            self._client.execute(RENEW, {"job": job.id, "token": job.claimToken})

        result = draft_questions(payload.blocks, payload.level, self._model, self._log, keep_alive=renew)
        self._client.execute(COMPLETE, {"job": job.id, "token": job.claimToken, "result": result})

    def _lexicon(self, job: Claimed) -> None:
        payload = LexiconPayload.model_validate(job.payload)

        def renew() -> None:
            self._client.execute(RENEW, {"job": job.id, "token": job.claimToken})

        if self._fake_translations:
            result = fake_items(payload.blocks, payload.language, payload.avoid)
        else:
            result = suggest_items(
                payload.blocks, payload.level, payload.language, payload.avoid, self._model, self._log, keep_alive=renew
            )
        self._client.execute(COMPLETE, {"job": job.id, "token": job.claimToken, "result": result})

    def _translate(self, job: Claimed) -> None:
        payload = TranslatePayload.model_validate(job.payload)

        def renew() -> None:
            self._client.execute(RENEW, {"job": job.id, "token": job.claimToken})

        paragraphs = [p.model_dump() for p in payload.paragraphs]
        if self._fake_translations:
            result = fake_translate(paragraphs, payload.locale)
            self._client.execute(COMPLETE, {"job": job.id, "token": job.claimToken, "result": result})
            return
        result = translate(paragraphs, payload.locale, self._model, self._log, keep_alive=renew)
        self._client.execute(COMPLETE, {"job": job.id, "token": job.claimToken, "result": result})

    def _chunks(self, job: Claimed) -> None:
        payload = ChunksPayload.model_validate(job.payload)
        sentences = [s.model_dump() for s in payload.sentences]

        def renew() -> None:
            self._client.execute(RENEW, {"job": job.id, "token": job.claimToken})

        if self._fake_translations:
            result = fake_chunks(sentences, payload.locale)
        else:
            result = translate_chunks(sentences, payload.locale, self._chunk_model, self._log, keep_alive=renew)
        self._client.execute(COMPLETE, {"job": job.id, "token": job.claimToken, "result": result})

    def _chunk_links(self, job: Claimed) -> None:
        payload = ChunkLinksPayload.model_validate(job.payload)
        items = [i.model_dump() for i in payload.items]

        def renew() -> None:
            self._client.execute(RENEW, {"job": job.id, "token": job.claimToken})

        if self._fake_translations:
            result = fake_chunk_links(items)
        else:
            result = link_chunks(items, payload.locale, self._chunk_model, self._log, keep_alive=renew)
        self._client.execute(COMPLETE, {"job": job.id, "token": job.claimToken, "result": result})

    def _analysis(self, job: Claimed) -> None:
        payload = AnalysisPayload.model_validate(job.payload)
        result = {"sentences": analyse_sentences([s.model_dump() for s in payload.sentences])}
        self._client.execute(COMPLETE, {"job": job.id, "token": job.claimToken, "result": result})

    def _dictionary_words(self, job: Claimed) -> None:
        payload = DictionaryWordsPayload.model_validate(job.payload)
        blocks = [b.model_dump() for b in payload.blocks]
        result = {"words": lesson_words(blocks), "phrases": lesson_phrases(blocks)}
        self._client.execute(COMPLETE, {"job": job.id, "token": job.claimToken, "result": result})

    def _dictionary_translate(self, job: Claimed) -> None:
        payload = DictionaryTranslatePayload.model_validate(job.payload)
        items = [i.model_dump() for i in payload.items]

        def renew() -> None:
            self._client.execute(RENEW, {"job": job.id, "token": job.claimToken})

        if self._fake_translations:
            result = fake_word_translations(items)
        else:
            result = translate_words(items, self._model, self._log, keep_alive=renew)
        self._client.execute(COMPLETE, {"job": job.id, "token": job.claimToken, "result": result})

    def _dictionary_details(self, job: Claimed) -> None:
        payload = DictionaryDetailsPayload.model_validate(job.payload)
        items = [i.model_dump() for i in payload.items]

        def progress(done: int, total: int) -> None:
            self._client.execute(PROGRESS, {"job": job.id, "token": job.claimToken, "done": done, "total": total})

        if self._fake_translations:
            result = fake_details(items)
        else:
            result = make_details(items, self._model, self._log, keep_alive=progress)
        self._client.execute(COMPLETE, {"job": job.id, "token": job.claimToken, "result": result})

    def _dictionary_voice(self, job: Claimed) -> None:
        """
        Each word in its voice, one file each. Credits are checked first and counted as words are said: voicing
        stops before `stopAt` of the month's characters, and the API pauses until it's resumed.
        """
        payload = DictionaryVoicePayload.model_validate(job.payload)
        usage = self._provider.usage()
        used = usage[0] if usage else 0
        files: list[dict[str, object]] = []
        failed: list[dict[str, str]] = []
        paused = False
        for n, item in enumerate(payload.items):
            if usage and usage[1] > 0 and (used + len(item.word)) / usage[1] >= payload.stopAt:
                paused = True
                break
            if n and n % 10 == 0:
                self._client.execute(RENEW, {"job": job.id, "token": job.claimToken})
            try:
                speech = self._provider.synthesize(item.word, item.voiceId, payload.modelId)
            except ProviderError as error:
                if error.retryable:
                    if not files:
                        raise
                    break  # keep what's done; the next batch carries on
                failed.append({"entryId": item.entryId, "error": str(error)[:300]})
                continue
            used += len(item.word)
            object_key = self._upload(job, speech.audio, speech.mime_type)
            files.append(
                {
                    "entryId": item.entryId,
                    "accent": item.accent,
                    "objectKey": object_key,
                    "mimeType": speech.mime_type,
                    "bytes": len(speech.audio),
                    "checksumSha256": hashlib.sha256(speech.audio).hexdigest(),
                    "durationMs": max(1, min(speech.duration_ms, 60_000)),
                }
            )
        result = {
            "provider": self._provider.name,
            "usage": {"used": used, "limit": usage[1]} if usage else None,
            "paused": paused,
            "files": files,
            "failed": failed,
        }
        self._client.execute(COMPLETE, {"job": job.id, "token": job.claimToken, "result": result})

    def _speaking_voice(self, job: Claimed) -> None:
        """Each sample answer of a speaking question read aloud in one voice, one file each (ADR 0042)."""
        payload = SpeakingVoicePayload.model_validate(job.payload)
        files: list[dict[str, object]] = []
        for n, item in enumerate(payload.items):
            if n:
                progress = {"done": n, "total": len(payload.items)}
                self._client.execute(PROGRESS, {"job": job.id, "token": job.claimToken, **progress})
            speech = self._provider.synthesize(item.text, payload.voiceId, payload.modelId)
            object_key = self._upload(job, speech.audio, speech.mime_type)
            files.append(
                {
                    "set": item.set,
                    "kind": item.kind,
                    "objectKey": object_key,
                    "mimeType": speech.mime_type,
                    "bytes": len(speech.audio),
                    "checksumSha256": hashlib.sha256(speech.audio).hexdigest(),
                    "durationMs": max(1, min(speech.duration_ms, 600_000)),
                }
            )
        result = {"provider": self._provider.name, "files": files}
        self._client.execute(COMPLETE, {"job": job.id, "token": job.claimToken, "result": result})

    def _upload(self, job: Claimed, audio: bytes, mime_type: str) -> str:
        """Puts a file where the API says; returns its object key."""
        upload = self._client.execute(UPLOAD, {"job": job.id, "token": job.claimToken, "type": mime_type})
        target = upload["createJobUpload"]
        res = self._http.put(self._upload_url(target["uploadUrl"]), content=audio, headers={"content-type": mime_type})
        res.raise_for_status()
        return str(target["objectKey"])

    def _tts(self, job: Claimed) -> None:
        if job.payload.get("mode") == "conversation":
            self._conversation(job, ConversationPayload.model_validate(job.payload))
            return
        payload = TtsPayload.model_validate(job.payload)
        speech = self._provider.synthesize(payload.text, payload.voiceId, payload.modelId)
        timings = word_timings(payload.text, payload.blocks, speech.alignment)
        self._finish(job, speech.audio, speech.mime_type, speech.duration_ms, speech.model_id, timings)

    def _conversation(self, job: Claimed, payload: ConversationPayload) -> None:
        speeches: list[Speech] = []
        timings: list[WordTiming] = []
        elapsed_ms = 0
        for part in parts_of(payload.turns, payload.maxPartCharacters):
            result = self._provider.dialogue([(t.text, t.voiceId) for t in part], payload.modelId)
            for turn, alignment in zip(part, result.turns, strict=True):
                timings.extend(turn_timings(turn.text, turn.blockId, turn.offset, alignment, elapsed_ms))
            speeches.append(result.speech)
            elapsed_ms += result.speech.duration_ms
        self._finish(job, join_audio(speeches), speeches[0].mime_type, elapsed_ms, payload.modelId, timings)

    def _finish(
        self,
        job: Claimed,
        audio: bytes,
        mime_type: str,
        duration_ms: int,
        model_id: str | None,
        timings: list[WordTiming],
    ) -> None:
        object_key = self._upload(job, audio, mime_type)
        result = {
            "objectKey": object_key,
            "mimeType": mime_type,
            "bytes": len(audio),
            "checksumSha256": hashlib.sha256(audio).hexdigest(),
            "durationMs": max(1, duration_ms),
            "modelId": model_id,
            "wordTimings": timings,
        }
        self._client.execute(COMPLETE, {"job": job.id, "token": job.claimToken, "result": result})
