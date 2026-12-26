# Schema changes

A schema change is a new numbered file in `migrations/`, never an edit to an applied one.
`db/schema.sql` is the schema they leave, every table, index and trigger at its current version: read it there, not in the migrations.
`worker/schema.test.ts` fails until `pnpm test -u` rewrites it.
The tables have no foreign keys: rebuilding the issues table would cascade into them.

A migration leaves the previous Worker working: `pnpm run deploy` migrates Cloudflare's database before the new Worker ships, and a rollback (`docs/data/rolling-back.md`) puts the old Worker back on the new schema.
So a migration adds (a table, a column with a default or NULL, a wider CHECK), and what the live Worker still reads or writes (a column, a table, a CHECK value) is dropped, renamed or narrowed one deploy later, once no deployed Worker uses it.

Status, priority, relation, label color, document color and event kind lists live in the Worker (`worker/issue-input.ts`, `worker/document-input.ts`, `worker/relations.ts`, `worker/events.ts`), and the store's types are derived from them.
The migrations' CHECKs repeat them: `worker/schema.test.ts` applies every migration to an empty SQLite database and fails when a CHECK refuses a value the Worker uses, or the Inbox triggers stop telling the right people.
A new status also needs its label, option and icon in `src/components/issues`.

SQLite can't change a CHECK, so changing one rebuilds the table.
Copy `migrations/0003_in_review_status.sql` for `issues` (it keeps the label links and the number counter) or `migrations/0012_sub_issues_and_relations.sql` for `issue_events` (it keeps the ids), and take the table's current columns, indexes and triggers from `db/schema.sql`, since dropping the old table drops its indexes and triggers.
Rebuilding a table `GET /api/issues` reads (`issues`, `issue_events`, `users` and seven more) drops its `part_` triggers with it: create them again, and end the migration with `UPDATE issue_parts SET version = lower(hex(randomblob(6)));`, so open tabs load what it changed.
The rename fails while a trigger on another table names the one being rebuilt (`notify_event` names `issues`): drop those before it, and create them again after.
