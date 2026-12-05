# ADR 0038: Chunk-by-chunk translations on Qwen3-4B-Instruct-2507 only

- Status: accepted (the chunk aligner of ADR 0037 is removed; Qwen3-14B no longer makes chunks)
- Date: 2026-12-05

## Context

The chunk aligner (ADR 0037) is fast and finds more of the right words than Qwen3-14B's chunk links, but about half
its Vietnamese pieces cut a word ("dụng" for "sử dụng"), which changes what learners read. Until that's fixed, the
owner wants the chunk-by-chunk translations made by a language model again, but a lighter one than Qwen3-14B, so the
Mac isn't kept busy: Qwen3-4B-Instruct-2507 (Apache-2.0; about 2.5 GB on disk, 3–4 GB of memory).

## Decision

- **Chunk translations and chunk links use only Qwen3-4B-Instruct-2507**: the worker's `CHUNK_LLM_BASE_URL` and
  `CHUNK_LLM_MODEL`, on a second llama-server at port 8401. There's no fallback: without it, chunk jobs make nothing
  (Try again once it runs); Qwen3-14B is never used for them. Every other AI job (sentence translations, vocabulary,
  questions, the dictionary, the writing bank) keeps Qwen3-14B on port 8400.
- **The chunk aligner is removed** (ADR 0037): its worker module, job, PyTorch dependency, model volume, switch
  (`CHUNK_TRANSLATION`) and "worth a look" marks on chunks.
- Same prompts as before (ADR 0021, 0022): the 4B makes each chunk's own translation, then the chunk links.

## Running the second model

```sh
~/llama.cpp/build/bin/llama-server -m ~/models/Qwen3-4B-Instruct-2507-Q4_K_M.gguf --alias qwen3-4b-2507 \
  --host 127.0.0.1 --port 8401 -ngl 0 --device none -c 8192 --jinja -t 4
```

- Same flags as the 14B (ADR 0007): CPU only, 4 threads. Both can run at once (about 14 GB together).
- If it isn't running, chunk jobs finish with nothing and the Script step offers Try again.

## Consequences

- Chunk translations are separate wording per chunk again (not exact pieces), and no longer cut words.
- The 4B needs plain numbered-line answers (ADR 0039): forced into the old JSON shape it copied the English. With them,
  on the 52 checked sentences, every sentence came back complete (about 4 s each per job, 5.3 GB of memory), and its
  chunk links scored F1 0.813 / 0.845 with 65% / 70% exact, against Qwen3-14B's 0.809 / 0.824 and 61% / 63%. Its chunk
  translations keep whole words; a few small slips ("traveling" → "đang di chuyển", "are" → "là").
- Two model servers to start by hand while preparing lessons.
