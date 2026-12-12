# Data

Issues, their activity and the Inbox live in D1 (binding `DB`), served by `worker/index.ts`. The client keeps a copy in the stores in `src/data/`, which call the Worker through `api()` in `src/data/api.ts`.

## Routes

- `GET /api/issues`: every issue with its labels, documents, relations, `key` and `formerKeys`, plus the labels, the users and the projects.
- `POST /api/issues`: a new issue; it takes `labels`, `documents`, `parentNumber` and `projectId` too. Without `projectId` it goes to the first project.
- An issue's `dueDate` is a day written YYYY-MM-DD, with no time or time zone, or null (`issues.due_date`, migration 0015). The app reads "today" from the browser's own calendar.
- `PATCH /api/issues/:number`: a `labels` list replaces the issue's labels, a `documents` list of ids its linked documents (`issue_documents`). `parentNumber` makes it a sub-issue; the Worker refuses a parent that is the issue itself or below it. `projectId` moves it to another project.
- `POST /api/projects`: a new project, a name and a key (2 to 5 letters or digits, stored uppercase); a key already taken is a 409.
- `PUT` and `DELETE /api/issues/:number/relations/:other`: set or remove how two issues relate. A pair has one relation in `issue_relations`, stored once and read from either end by `worker/relations.ts`; both issues record the change.
- `POST /api/labels`: a new label takes the least-used color unless one is given.
- `GET /api/issues/:number/activity`, `POST /api/issues/:number/comments`, and `PATCH` and `DELETE /api/issues/:number/comments/:id` (your own only; deleting one deletes its replies).
- `POST /api/issues/:number/comments/:id/reactions`: toggles your emoji on any comment (`comment_reactions`). The picker's emoji and names are in `src/components/issues/emoji.ts`.
- `GET /api/inbox` lists your notifications, each with its issue's key; `PATCH /api/inbox` marks issues read or unread. With `?today=YYYY-MM-DD` (the app always sends the browser's day), it first records a `due` event on each open issue assigned to you that is due by then, once per due date.
- `POST /api/uploads`: the raw file as the body, answered with `{ url }`. It's stored in R2 (binding `UPLOADS`, bucket `tack-uploads`) under a random id. `checkUpload` in `worker/uploads.ts` tells the type from the first bytes, whatever the request claims: PNG, JPEG, GIF or WebP, never SVG (it can carry scripts), up to 10 MB (10 × 1024 × 1024 bytes, answered before the type); `worker/uploads.oracle.test.ts` holds it to that. `GET /api/uploads/:id` serves it to signed-in people only, `private` and `immutable` with `nosniff`. Each upload also gets a row in `uploads` (migration 0019: who, when, and `last_seen`), written before the file, so a file never exists without one. See Uploads below for how unused ones are deleted.
- `PATCH /api/account`: your own `name` (1–80 characters, something visible) and `avatarUrl` (an https URL up to 2000 characters, or null for initials). It answers with you, as `GET /api/session` does. The picture is a URL, not an upload: one column and no storage; an uploaded one could later set the same column to an R2 address.
- `POST /api/account/password`: `currentPassword` and `newPassword` (12 characters or more, as `pnpm add-user` asks). A wrong current password is a 403, never a 401, which the app reads as signed out. It shares sign-in's limit of 5 tries a minute, keyed by account. Sessions already signed in stay signed in: the cookie holds no password.

## Projects

Every issue is in one project (`issues.project_id`, `projects`). Its key, like WEB-3, is its project's key and its number in that project (`issues.key_number`); `issues.number` stays the id every route, parent, relation, event and the Inbox use, and the app's URLs use the key in lowercase (`/issues/web-3`, `/projects/web`; capitals open the same page). Triggers from `migrations/0013_projects.sql` number an issue from its project's `next_number` when it is created, and again when it moves; a move keeps the old key in `issue_former_keys`, so old links still open it. Numbers are never reused. The Worker moves an issue with `key_number = NULL` in the same UPDATE, so its old number never clashes in the new project. Labels, documents, relations and sub-issues are shared across projects. A move isn't recorded in the activity.

`worker/api.test.ts` calls every route against a real local D1: Miniflare (the engine `cf dev` runs) holds the database with every migration applied, and the Worker's `fetch` runs in Node with its bindings. A new route gets a test there. An error a route doesn't handle is logged and answered as a JSON 500, like every other failure.

`worker/issue-input.ts` validates every issue, label, project, comment and reaction body (`worker/text.ts`: limits count characters as people do, so an emoji is one, and a title needs something visible; a reaction is one emoji on Unicode's recommended list). `worker/document-input.ts` does the same for documents and `worker/relations.ts` for relations. Each has an oracle (`worker/*.oracle.test.ts`) that holds it to that. `worker/account-input.ts` validates the account routes; it has no oracle yet, only the route tests in `worker/api.test.ts`.

## Activity

An issue's activity is `issue_events`. The PATCH route records each status, priority, assignee, parent, due date (`due-date`) and label change itself, before its UPDATE, so a newly tracked field needs a line in `trackedFields` and a sentence in `src/components/issues/describe-event.tsx`. A new event kind also needs the `issue_events` CHECK (see Schema changes) and `IssueEvent` in `src/data/activity.ts`, which holds the feeds.

Comments are Markdown, typed as is in the comment box and shown with the `Markdown` primitive. A comment with a `parentId` is a reply, one level deep, shown inside its parent's card. A link to a comment ends in `#comment-<id>`; the feed scrolls to it and flashes its outline. A comment mentions someone with "@" and their full name, which the comment box's @ list inserts; the Worker stores who in the event's `mentions` (`worker/inbox.ts`).

## Inbox

The Inbox (`/inbox`, `G` then `N`) is `notifications`, filled by triggers on `issue_events`, not by the Worker: a mention, a reply to your comment, the issue assigned to you, or anything else on an issue assigned to you, never your own events. An issue reaching its due date has no trigger to fire on, so the Inbox route records it as a `due` event with no user when your Inbox loads on or after that day (the trigger then tells the assignee). Not a Cron Trigger: Tack stores no time zone, and only the browser knows which day it is for you; the Inbox already reloads every minute. Every way an event gets recorded tells the same people. `src/data/inbox.ts` reloads it every minute and on window focus, and opening an issue marks it read.

## Uploads

A text holding `![name](/api/uploads/<id>)` is the only link to an upload: an issue's description, a comment or reply (`issue_events.body`), or a document. A new kind of text that can hold images needs a line in `texts` in `worker/sweep-uploads.ts`, or its images get deleted.

A Cron Trigger (`cloudflare.config.ts`, daily at 03:00 UTC) runs `sweepUploads`. It reads every text that mentions `/api/uploads/` once, sets `last_seen` to now on every upload they name, then deletes each upload whose `last_seen` is more than two days old: the R2 file first, then the row, so a failed delete is tried again the next day. Two days against a daily sweep means an image lives at least a day after the last text using it lets go (time to undo, or to cut it from one text and paste it into another), and a new one at least two days before it has to be in a saved text. An image in two texts stays while either holds it. Uploads from before migration 0019 have no row and are never swept: nothing was deployed then, so only local dev buckets hold any.

`cf dev` can't fire a Cron Trigger, so under `pnpm dev` on localhost `POST /api/dev/sweep-uploads` runs the sweep now and answers the ids it deleted (anywhere else it's a 404, or a 401 signed out). `pnpm db:sql "UPDATE uploads SET last_seen = '2000-01-01'"` first makes every unused upload old enough to go.

## Client stores

`src/data/issues.ts`: `useIssues`, `useIssue`, `useIssueByKey` (a current or former key), `useIssuesStatus`, `useLabels`, `useProjects`, `issueKey(number)`, `createIssue`, `createLabel`, `createProject`, `setRelation`, and `updateIssue`, which applies a change at once, sends one issue's changes one at a time in order, and reloads from the server if one fails; a reload that was on its way while a save came back reads again, so it never shows an older copy. `usePeople()` comes with the issues, each with `avatarUrl`; `src/data/account.ts` saves your own name and picture, sets `getMe()` from the answer and reloads the issues so the people list shows them. `src/data/view.ts` holds the list view options (layout, list or board; filters, grouping, ordering, completed issues, display properties, collapsed groups), saved in localStorage, plus the order the last list showed, which the issue stepper walks.

## Schema changes

A schema change is a new numbered file in `migrations/`, never an edit to an applied one. The tables have no foreign keys: rebuilding the issues table would cascade into them.

Status, priority, relation, label color, document color and event kind lists live in the Worker (`worker/issue-input.ts`, `worker/document-input.ts`, `worker/relations.ts`, `worker/events.ts`), and the store's types are derived from them. The migrations' CHECKs repeat them: `worker/schema.test.ts` applies every migration to an empty SQLite database and fails when a CHECK refuses a value the Worker uses, or the Inbox triggers stop telling the right people. A new status also needs its label, option and icon in `src/components/issues`.

SQLite can't change a CHECK, so changing one rebuilds the table. Copy `migrations/0003_in_review_status.sql` for `issues` (it keeps the label links and the number counter; carry over every column added since, like `parent_number`, `project_id` and `key_number`, and recreate the numbering triggers and `issues_by_key` from 0013) or `migrations/0012_sub_issues_and_relations.sql` for `issue_events` (it keeps the ids and recreates the Inbox triggers).
