# ADR 0046: Chatting with an AI friend

- Status: accepted
- Date: 2026-12-27

## Context

The owner wants learners to chat in English as they would with a friend, keeping a natural flow, and to see their
mistakes corrected as they go: each error highlighted in red under the message. They chose: errors in red with the
fix in green and a short "why"; only real errors corrected (casual chat style left alone); the learner picks a level
and a topic; chats kept in the browser (learners have no accounts yet); Qwen3-4B for both the replies and the
corrections, to keep replies quick and the Mac cool.

## Decision

- **Website.** `/chat`, in the main menu. The learner picks a level (A1–C2) and a topic (anything, daily life,
  travel, food, work and study, hobbies, films and music); Sam, the AI friend, opens the chat. Under a learner
  message with errors, a correction shows the message with each error in red, crossed out, and its fix in green, and
  "Why?" (folded) lists each change with its type and reason. A correct message gets no correction. Sam always
  answers what the learner meant and never mentions mistakes. Enter sends; messages are at most 60 words. "New chat"
  starts again.
- **Kept in the browser.** The chat is saved in localStorage (`english-skills:chat:v1`, the last 200 messages). Each
  turn sends only the last 10 messages; the API and the writing service store nothing and never log messages.
- **API.** The public mutation `chatTurn(level, topic, history, message)` (no message: Sam opens the chat) checks the
  input, is rate-limited (10 a minute per visitor) and calls the writing service. `UNAVAILABLE` when the local AI
  isn't running; the page then says the AI friend is offline, with "Try again".
- **Writing service.** `POST /chat` runs two things at once: Sam's reply (Qwen3-4B, plain text, temperature 0.7, at
  the level's style) and the Writing check on the message (ADR 0026/0041: the model fixes, ERRANT places each fix on
  the learner's words). Changes to capitals and spacing, punctuation and contractions are dropped, and the corrected
  message keeps the learner's casual style. A failed correction never stops the chat: Sam still replies.
- **Tests.** `WRITING_PROVIDER=fake` adds a fixed chat friend; Python, API and browser tests cover the reply, the
  correction (real errors only), limits and the saved chat.

## Consequences

- About 3 seconds to open a chat and 5–10 seconds a message on this Mac.
- Qwen3-4B misses some errors (in a first try it fixed "cook → cooked" but not "eat → ate") and can explain one
  wrongly (ADR 0041). The page says AI replies can be wrong.
- Not yet: voice messages, listening to a message, saving words to a review list, chatting with people (needs
  accounts and moderation).
