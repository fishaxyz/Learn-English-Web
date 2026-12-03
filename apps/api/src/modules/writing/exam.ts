/**
 * The writing bank's questions, hints and sample answers are the site's own (ADR 0027): nothing that names a real exam
 * (IELTS, TOEFL, Cambridge…) or uses an exam's stock instructions. The worker's prompts say so and it re-asks; this is
 * the API's check on what is saved. The same pattern as services/python-engine/src/content_engine/writing/correctors.py.
 */
const EXAM =
  /\b(ielts|toefl|toeic|cambridge (english|exams?|assessment)|fce|cae|cpe|pte academic|band scores?|(writing |speaking )?task [12]|to what extent do you agree|discuss both (these |the )?views|advantages outweigh)\b/i;

export const refersToExam = (text: string) => EXAM.test(text);

export const NOT_AN_EXAM =
  "Keep the bank our own: no real exam names (such as IELTS), band scores or exam instructions (such as “To what extent do you agree or disagree?”)";
