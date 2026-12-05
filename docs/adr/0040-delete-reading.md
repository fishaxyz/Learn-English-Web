# ADR 0040: Deleting a reading for good

- Status: accepted (adds one exception to "published revisions are immutable", ADR 0002)
- Date: 2026-12-05

## Context

The Reading Library could only archive a published lesson: it leaves the site, but every revision stays. Drafts
nobody wants (tests, false starts, an Auto Create Lesson that went wrong) had no way out at all. The owner wants a
Delete in the Reading Library. The database refuses to delete any revision that was ever published (migration
0002), on purpose: what learners saw is a record.

## Decision

- **Who:** owners and admins (`content.delete`, like Archive and Publish now). Other roles don't see it; the API
  refuses them, and people from another site get "not found".
- **Which lessons (owner's choice, changed the same day):** any of them: drafts, archived lessons and live ones.
  At first a live lesson had to be archived before it could be deleted; the owner then asked for live lessons to be
  deletable directly, behind a confirm modal.
- **Confirming:** a modal (the browser's `<dialog>`: focus stays inside, Esc or the backdrop cancels) says what
  goes and that it can't be undone. For a lesson that was ever published it also says so (a live one: "Learners
  lose it straight away, and its link stops working") and **"Delete for good" waits until DELETE is typed**,
  exactly. The API has the same rule: a lesson that was ever published needs `confirmPublished: true`, or it answers
  `CONFLICT`, so a stray call can't take a lesson off the site.
- **Where:** "Delete…" in each reading's "…" menu in the Reading Library, and "Delete lesson" under the editor's
  side panel (after Archive); the editor returns to the library afterwards.
- **What goes:** the resource and, by the database's cascades, every localization and revision with its topics,
  questions and answer keys, question suggestions, lexical items, translations, chunk translations, analyses,
  voice-over records and Quick dictionary word links. Its background jobs (queued or running, matched by
  `revisionId`) are cancelled ("The lesson was deleted"); a worker's late result is refused, as for any job that
  isn't RUNNING. Media nothing else uses is removed: the `media_assets` records, then the files after the commit
  (`MediaStorage.remove`; a file that can't be removed is logged and left). The Quick dictionary's words and their
  audio are shared by all lessons, so they stay. The website's cached pages for its addresses are refreshed, and the
  address becomes free again.
- **The exception to immutability** (migration 0035): `guard_frozen_revision` and `guard_frozen_children` allow a
  DELETE (never an UPDATE) while `app.deleting_resource` is set, which the API does with `set_config(…, true)`, local
  to the delete's own transaction, after its checks. (The migration's comment still says "archived first": that was
  the first version of the rule; the check lives in the API.) A word sense's examples, pronunciations and glosses stay frozen.
- **The record:** an audit event `resource.deleted` keeps who deleted it, when, its title, addresses, number of
  revisions, whether it was ever published, whether it was live and how many files went. Nothing else of the lesson is kept: restoring
  needs a database backup.

## Consequences

- Any lesson, even a live one, can now disappear completely; the audit log is what's left of it. Learners with its
  link get "not found".
- Deleting one voice-over (not the lesson) still leaves its file in storage, as before; only a whole-lesson delete
  tidies files up.
- The S3-compatible storage driver, when it's written, must implement `remove`.
