# ADR 0039: Chunk jobs answered in numbered lines, not forced JSON

- Status: accepted (changes how ADR 0021 and 0022 ask the language model; nothing stored changes)
- Date: 2026-12-05

## Context

The chunk-by-chunk translations and chunk links asked the language model for a nested JSON answer, enforced by
llama.cpp's grammar (`{"sentences": [{"n": 1, "chunks": [{"k": 1, "text": "…"}]}]}`), four sentences per request.
Qwen3-14B fills it correctly. Qwen3-4B-Instruct-2507, the lighter model chosen for these jobs (ADR 0038), copies the
English chunks back into it or answers empty lists; asked the same question in plain text, it answers correctly
("1. Chúng / 2. sử dụng / …").

## Decision

- **The model answers in plain numbered lines**, one per chunk ("1. Đèn đường"), one sentence per request; the
  request ends with the exact form expected. `LanguageModel.text` asks without a JSON grammar.
- **A middleware reads them** (`translations/lines.py`): lines numbered "1.", "1)", "1:" or "1 -"; other lines
  ignored; markdown bold and quotes trimmed; the first answer per number wins; "-" or "none" is an empty answer.
- **Checks before anything is kept**:
  - chunk translations: every chunk answered and none empty, else the sentence is left for Try again; a sentence
    whose every answer just repeats its English chunk is rejected (a name kept as it is, among real translations,
    is fine);
  - chunk links: as before, a piece is kept only if it's really in the translation, as whole words, not overlapping.
- **Same results as before**: the worker turns the lines into the same job result JSON, the API checks and stores the
  same JSON (`chunk_translations.chunks`, `sentence_translations.chunk_links`). The API, the dashboard and the reading
  page don't change. Qwen3-14B uses the same way of asking.

## Consequences

- One request per sentence instead of four: more requests, each short; small models stay on track.
- A model's answer can't break the JSON the site stores: it's built by our code from checked lines.
