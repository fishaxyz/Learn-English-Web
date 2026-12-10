import type { SiteRoleValue } from "../models";

/**
 * Who may do what, per site (AGENTS.md §5.6). Editors write; reviewers approve and publish; admins also
 * archive and manage members; owners can do everything. Viewers only read.
 */
const RULES = {
  "content.read": ["OWNER", "ADMIN", "EDITOR", "REVIEWER", "VIEWER"],
  "content.write": ["OWNER", "ADMIN", "EDITOR"],
  "content.submit": ["OWNER", "ADMIN", "EDITOR"],
  "content.review": ["OWNER", "ADMIN", "REVIEWER"],
  "content.publish": ["OWNER", "ADMIN", "REVIEWER"],
  /** Publish a draft straight away, without the review queue: people who may both write and approve. */
  "content.publishNow": ["OWNER", "ADMIN"],
  "content.archive": ["OWNER", "ADMIN"],
  /** Delete a lesson for good (ADR 0040): never-published drafts, or archived lessons. */
  "content.delete": ["OWNER", "ADMIN"],
  "lexicon.write": ["OWNER", "ADMIN", "EDITOR"],
  "lexicon.publish": ["OWNER", "ADMIN", "REVIEWER"],
  /** Approving a lesson's vocabulary sheet items (ADR 0030): editors add the sheet, an owner or admin approves. */
  "vocabulary.approve": ["OWNER", "ADMIN"],
  /** The writing bank (ADR 0027): making, approving and seeing its questions. */
  "writing.bank": ["OWNER", "ADMIN"],
  /** The speaking bank (ADR 0042): making, approving and seeing its questions and sample answers. */
  "speaking.bank": ["OWNER", "ADMIN"],
  /** Auto Create Lesson (ADR 0029): the local AI writes a lesson. */
  "lessons.auto": ["OWNER", "ADMIN"],
  /** Local AI models (ADR 0043): switching the models on the Mac that runs the site. */
  "local-ai.manage": ["OWNER", "ADMIN"],
} as const satisfies Record<string, readonly SiteRoleValue[]>;

export type Permission = keyof typeof RULES;

export function can(role: SiteRoleValue | undefined, permission: Permission): boolean {
  return role !== undefined && (RULES[permission] as readonly SiteRoleValue[]).includes(role);
}
