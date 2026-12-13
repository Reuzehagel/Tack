# Data

Issues, their activity and the Inbox live in D1 (binding `DB`), served by `worker/index.ts`. The client keeps a copy in the stores in `src/data/`, which call the Worker through `api()` in `src/data/api.ts`.

## Routes

- `GET /api/issues`: every issue with its labels, documents, relations, `key` and `formerKeys`, plus the labels, the users and the projects.
- `POST /api/issues`: a new issue; it takes `labels`, `documents`, `parentNumber` and `projectId` too. Without `projectId` it goes to the first open (unarchived) project.
- An issue's `dueDate` is a day written YYYY-MM-DD, with no time or time zone, or null (`issues.due_date`, migration 0015). The app reads "today" from the browser's own calendar.
- An issue's `sortOrder` is its place in the list's Manual ordering, lower first (`issues.sort_order`, a REAL, migration 0021). A new issue without one goes above every other (the migration's trigger), so it tops its group. The app saves a drop as a number halfway between the new neighbors (`src/components/issues/manual-order.ts`) and renumbers the group one apart when they are too close. A `PATCH` of `sortOrder` alone isn't an edit: it leaves `updated_at` and records nothing.
- An issue's `completedAt` is when it last moved to done or canceled from an open status, null while open (`issues.completed_at`, migration 0022). Triggers set and clear it, so every route that changes a status keeps it right; done to canceled keeps the time. The list's Completed → Past week reads it.
- `PATCH /api/issues/:number`: a `labels` list replaces the issue's labels, a `documents` list of ids its linked documents (`issue_documents`). `parentNumber` makes it a sub-issue; the Worker refuses a parent that is the issue itself or below it. `projectId` moves it to another project.
- `POST /api/projects`: a new project, a name and a key (2 to 5 letters or digits, stored uppercase); a key already taken is a 409. A key is taken when another project has it or had it (`project_former_keys`), or an issue once had a key under it (`issue_former_keys`, like WEB-3 after WEB was deleted); a project may take its own old key back.
- `PATCH /api/projects/:id`: any of `name`, `key` and `archived` (true or false). A new key renames every issue key in the project, since keys are built from it: the old ones go to `issue_former_keys` and the project's old key to `project_former_keys`, so `/issues/web-3` and `/projects/web` still open them. Taking an old key back drops the former keys that are current again. The last open project can't be archived (409), and new issues without a `projectId` skip archived ones.
- `DELETE /api/projects/:id`: only a project with no issues (409 otherwise, so the app offers archiving), and never the last open one: new issues need a project to go to.
- `PUT` and `DELETE /api/issues/:number/relations/:other`: set or remove how two issues relate. A pair has one relation in `issue_relations`, stored once and read from either end by `worker/relations.ts`; both issues record the change.
- `POST /api/labels`: a new label takes the least-used color unless one is given. `PATCH /api/labels/:name` renames it (another label's name in any case is a 409) or changes its color; `labels.name` is the key `issue_labels` points at with no `ON UPDATE`, so a rename adds the new label, moves the links and drops the old one in one batch. Past `labels` events keep the old name. `DELETE /api/labels/:name` takes it off every issue. The Labels page (`/labels`) manages them; `updateLabel` and `deleteLabel` in `src/data/issues.ts` follow the change in the issues and the list's label filter.
- `GET /api/issues/:number/activity`, `POST /api/issues/:number/comments`, and `PATCH` and `DELETE /api/issues/:number/comments/:id` (your own only; deleting one deletes its replies).
- `POST /api/issues/:number/comments/:id/reactions`: toggles your emoji on any comment (`comment_reactions`). The picker's emoji and names are in `src/components/issues/emoji.ts`.
- `GET /api/inbox` lists your notifications, each with its issue's key; `PATCH /api/inbox` marks issues read or unread; `PUT /api/inbox/archived/:number` archives an issue's notifications (`notifications.archived_at`) and marks them read, `DELETE` brings them back. With `?today=YYYY-MM-DD` (the app always sends the browser's day), it first records a `due` event on each open issue assigned to you that is due by then, once per due date.
- `POST /api/uploads`: the raw file as the body, answered with `{ url }`. It's stored in R2 (binding `UPLOADS`, bucket `tack-uploads`) under a random id. `checkUpload` in `worker/uploads.ts` tells the type from the first bytes, whatever the request claims: PNG, JPEG, GIF or WebP, never SVG (it can carry scripts), up to 10 MB (10 × 1024 × 1024 bytes, answered before the type); `worker/uploads.oracle.test.ts` holds it to that. `GET /api/uploads/:id` serves it to signed-in people only, `private` and `immutable` with `nosniff`. Each upload also gets a row in `uploads` (migration 0019: who, when, and `last_seen`), written before the file, so a file never exists without one. See Uploads below for how unused ones are deleted. `POST /api/account/avatar` stores a file the same way (`storeUpload` in `worker/index.ts`) and makes it your picture, answering with you; `PATCH /api/account`'s `avatarUrl` stays an https link or null.
- `PATCH /api/account`: your own `name` (1–80 characters, something visible) and `avatarUrl` (`users.avatar_url`, an https URL up to 2000 characters, or null for initials). It answers with you, as `GET /api/session` does. The picture is a URL, not an upload: one column and no storage; an uploaded one could later set the same column to an R2 address.
- `POST /api/account/password`: `currentPassword` and `newPassword` (12 characters or more, as `pnpm add-user` asks). A wrong current password is a 403, never a 401, which the app reads as signed out. It shares sign-in's limit of 5 tries a minute, keyed by account. A change bumps `users.session_version` (migration 0017), which signs out every session the account has, and answers with a new cookie at the new version, so the browser that changed it stays signed in.
- `POST /api/account/sign-out-others`: the same bump and new cookie without a password change. A cookie from before session versions has no version part and is refused.
- `GET /api/setup` answers `{ needed }`, true while no user has a password. `POST /api/setup` (`email`, `name`, `password`) makes that first account in one statement that checks it's still needed, so two at once can't both get in (409 after), and answers like `/api/login`, with a cookie. It and `POST /api/join` need no session and share sign-in's 5 tries a minute per IP.
- Invites (migration 0026, `invites`): `GET /api/invites`, `POST /api/invites` (`email`; answered once with the token, which only its SHA-256 is kept of, like an agent's; the same email again replaces it; an email whose account can sign in, or an agent's, is a 409), `DELETE /api/invites/:id`. An agent's token gets a 403 on all three. `GET /api/join/:token` answers the invite's `{ email }`, or 404 once it's expired (7 days), revoked or used. `POST /api/join` (`token`, `name`, `password`) makes the account, or takes over one at that email that can't sign in yet (no password, not an agent), deletes the invite and signs it in. `parseEmail` and `parseNewAccount` in `worker/account-input.ts` check these bodies, held by `worker/sign-up-input.oracle.test.ts`: an email is trimmed, one @ with something on each side, every character visible (no U+200B making a lookalike of another address), at most 254 code points; a name and password follow the account rules.

## GitHub link

A pull request that mentions an issue's key shows on that issue, and merging it moves the issue to Done.

- **The route.** GitHub calls `POST /api/github/webhook`. It needs no session cookie, only GitHub's signature.
  - `worker/github.ts` checks `X-Hub-Signature-256`: `sha256=` and the lowercase hex HMAC-SHA256 of the exact body under the `GITHUB_WEBHOOK_SECRET` secret.
  - With no secret set the route answers 503. A missing or wrong signature gets a 401.
  - Only `pull_request` events with the actions opened, edited, reopened or closed do anything. A ping, another event or another action gets a 204, and a signed body it can't read a 400.
  - `worker/github.ts` parses the payload. It's a trust boundary, so it has an oracle (`worker/github.oracle.test.ts`).
- **Finding keys.** The keys come from the PR's title, body and branch name, in any case (`TCK-12`, `tck-12-fix-login`).
  - Only keys of existing projects count. A key that letters or digits touch isn't one, so `TCK-123` never mentions TCK-12.
  - A key an issue had before it moved (`issue_former_keys`) finds it too.
- **Storage.** `pull_requests` holds each PR as its latest delivery described it: repo, number, title, URL, state (open, closed or merged) and author login. `issue_pull_requests` links it to the issues it mentions now.
  - Each delivery replaces the PR's links, so editing a key out of the title unlinks that issue.
  - `GET /api/issues/:number/pull-requests` lists an issue's PRs. The issue page shows them in its sidebar, each linking to GitHub (`pull-requests.tsx` in `src/components/issues`, its store `src/data/pull-requests.ts`).
- **Merging.** A `closed` delivery with `merged: true` moves each linked issue to Done, unless it's already Done or Canceled.
  - It records a `pr-merged` event with no user. `from_value` is the old status, and `to_value` the PR as JSON `{ repo, number, title, url }`.
  - The Inbox trigger tells the assignee. A redelivery changes nothing, since the issue is already Done.

Setting it up, at deploy time:

1. Pick a long random secret and store it on the Worker with `cf workers secrets update GITHUB_WEBHOOK_SECRET --worker tack --text <secret>`. Locally, add a `GITHUB_WEBHOOK_SECRET=<secret>` line to `.dev.vars` and restart `pnpm dev`.
2. On GitHub, open the repository's Settings, then Webhooks, then Add webhook, and fill in:
   - Payload URL: `https://<the deployed Worker's address>/api/github/webhook`
   - Content type: `application/json`
   - Secret: the same secret
   - Events: "Let me select individual events", then only **Pull requests**.

   GitHub sends a ping when the webhook is saved, and Tack answers it with a 204.

3. To test without GitHub, sign a body yourself and post it with its `X-GitHub-Event: pull_request` and `X-Hub-Signature-256` headers. `worker/api-github.test.ts` shows the payload's shape.

## Agents and MCP

An agent (Claude, a script) is a user with a token instead of a password, added with `pnpm add-agent` (`scripts/add-agent.ts`). It can be assigned issues, mentioned and told in its Inbox like anyone, and its changes show under its own name.

- **The token.** `users.token_hash` holds the SHA-256 of the token, never the token (migration 0023). `authenticate` in `worker/index.ts` takes `Authorization: Bearer <token>` on every route that needs someone signed in. A wrong token is a 401 and never falls back to a cookie. A token can't sign in on `/api/login`, and the same name again in `pnpm add-agent` replaces it. Deleting the user's `token_hash` takes it back.
- **The MCP server.** `/api/mcp` (`worker/mcp.ts`, the official SDK's stateless Streamable HTTP transport) serves the tools `workspace`, `list_issues`, `get_issue`, `create_issue`, `update_issue`, `comment`, `relate`, `inbox`, `list_documents`, `get_document` and `write_document`. They name issues by key (TCK-12), projects by key and people by name (or "me"), and they call the app's own routes through `route()`, so every write meets the same parsers and checks and records the same activity. A mistake the agent can fix (an unknown key, label or person) comes back as a tool error listing what exists. A person's session cookie works on `/api/mcp` too.
- **Managing them.** Settings → Agents calls `GET /api/agents` (every agent, `connected` while it has a token), `POST /api/agents` (a name by the account name rule, answered with the agent and its token, once), and `POST` or `DELETE /api/agents/:id/token` (a new token replacing the old, or none). `users.is_agent` (migration 0024) marks agents, so one stays listed after its token goes. An agent's own token gets a 403 on all of them: a token can't make tokens. Deleting one is `DELETE /api/members/:id`, as for a person (Accounts in `docs/app.md`); `GET /api/members` lists everyone, with no email for an agent (its stored one is a placeholder).
- **Connecting.** `claude mcp add --transport http tack <Tack's address>/api/mcp --header "Authorization: Bearer <token>"`, which `pnpm add-agent` prints. Claude.ai's connectors need OAuth, which Tack doesn't have yet.
- `worker/api-mcp.test.ts` drives it with the SDK's own client.

## Projects

Every issue is in one project (`issues.project_id`, `projects`). Its key, like WEB-3, is its project's key and its number in that project (`issues.key_number`); `issues.number` stays the id every route, parent, relation, event and the Inbox use, and the app's URLs use the key in lowercase (`/issues/web-3`, `/projects/web`; capitals open the same page). Triggers from `migrations/0013_projects.sql` number an issue from its project's `next_number` when it is created, and again when it moves; a move keeps the old key in `issue_former_keys`, so old links still open it. Numbers are never reused. The Worker moves an issue with `key_number = NULL` in the same UPDATE, so its old number never clashes in the new project. Labels, documents, relations and sub-issues are shared across projects. A move is a `project` event in the issue's activity, from and to holding project ids (migration 0016).

The `worker/api-*.test.ts` files call every route against a real local D1, one file per area (signing in and the account, issues, projects and labels, comments and the Inbox, documents, uploads, GitHub). `worker/api-harness.ts` gives each file its own Miniflare (the engine `cf dev` runs), with every migration applied, so the files run in parallel; the Worker's `fetch` runs in Node with its bindings. A new route gets a test in its area's file. An error a route doesn't handle is logged and answered as a JSON 500, like every other failure.

`worker/issue-input.ts` validates every issue, label, project, comment and reaction body (`worker/text.ts`: limits count code points, as SQLite does, so 😀 is one, and a title needs something visible; a reaction is one emoji on Unicode's recommended list). `worker/document-input.ts` does the same for documents and `worker/relations.ts` for relations. Each has an oracle (`worker/*.oracle.test.ts`) that holds it to that. `worker/account-input.ts` validates the account routes, with its own oracle: name and picture limits count characters the same way, a picture is any text the URL parser reads as https, and passwords count as `pnpm add-user` counts them (JavaScript's length) and are never trimmed.

## Activity

An issue's activity is `issue_events`. The PATCH route records each status, priority, assignee, parent, due date (`due-date`), project and label change itself, before its UPDATE, so a newly tracked field needs a line in `trackedFields` and a sentence in `src/components/issues/describe-event.tsx`. A new event kind also needs the `issue_events` CHECK (see Schema changes) and `IssueEvent` in `src/data/activity.ts`, which holds the feeds.

Comments are Markdown, typed as is in the comment box and shown with the `Markdown` primitive. A comment with a `parentId` is a reply, one level deep, shown inside its parent's card. A link to a comment ends in `#comment-<id>`; the feed scrolls to it and flashes its outline. A comment mentions someone with "@" and their full name, which the comment box's @ list inserts; the Worker stores who in the event's `mentions` (`worker/inbox.ts`).

## Inbox

The Inbox (`/inbox`, `G` then `N`) is `notifications`, filled by triggers on `issue_events`, not by the Worker: a mention, a reply to your comment, the issue assigned to you, or anything else on an issue assigned to you, never your own events. An issue reaching its due date has no trigger to fire on, so the Inbox route records it as a `due` event with no user when your Inbox loads on or after that day (the trigger then tells the assignee). Not a Cron Trigger: Tack stores no time zone, and only the browser knows which day it is for you; the Inbox already reloads every minute. Every way an event gets recorded tells the same people. `src/data/inbox.ts` reloads it every minute and on window focus, and opening an issue marks it read. Archiving takes an issue out of the Inbox into Archived (`?archived=true`) until anything new happens on it: the new notification arrives unarchived, so the issue shows in the Inbox again.

## Uploads

Images pasted or dropped into a description, document, comment or the new-issue dialog are stored by `POST /api/uploads` (`cf dev` keeps a local bucket under `.cloudflare/state`) and kept in the text as `![name](/api/uploads/<id>)`. `uploadImage(file)` in `src/data/uploads.ts` is what the fields get as their `uploadImage` prop; it first shrinks a picture over 2560px on its long side (or over 2 MB) in the browser (`src/data/shrink-image.ts`): a JPEG stays JPEG, a photo becomes JPEG, a screenshot or anything transparent stays PNG, and a GIF goes as it is.

That text is the only link to an upload: an issue's description, a comment or reply (`issue_events.body`), or a document. A new kind of text that can hold images needs a line in `texts` in `worker/sweep-uploads.ts`, or its images get deleted.

A Cron Trigger (`cloudflare.config.ts`, daily at 03:00 UTC) runs `sweepUploads`. It reads every text that mentions `/api/uploads/` once (and every picture, `users.avatar_url`), sets `last_seen` to now on every upload they name, then deletes each upload whose `last_seen` is more than two days old: the R2 file first, then the row, so a failed delete is tried again the next day. Two days against a daily sweep means an image lives at least a day after the last text using it lets go (time to undo, or to cut it from one text and paste it into another), and a new one at least two days before it has to be in a saved text. An image in two texts stays while either holds it. Uploads from before migration 0019 have no row and are never swept: nothing was deployed then, so only local dev buckets hold any.

`cf dev` can't fire a Cron Trigger, so under `pnpm dev` on localhost `POST /api/dev/sweep-uploads` runs the sweep now and answers the ids it deleted (anywhere else it's a 404, or a 401 signed out). `pnpm db:sql "UPDATE uploads SET last_seen = '2000-01-01'"` first makes every unused upload old enough to go.

## Client stores

`src/data/issues.ts`: `useIssues`, `useIssueByKey` (a current or former key), `useIssuesStatus`, `useLabels`, `useProjects`, `issueKey(number)`, `createIssue`, `createLabel`, `createProject`, `updateProject`, `deleteProject`, `setRelation`, and `updateIssue`, which applies a change at once, sends one issue's changes one at a time in order, and reloads from the server if one fails; a reload that was on its way while a save came back reads again, so it never shows an older copy. `usePeople()` comes with the issues, each with `avatarUrl`; `src/data/account.ts` saves your own name and picture, sets `getMe()` from the answer and reloads the issues so the people list shows them. `src/data/view.ts` holds the list view options (layout, list or board; filters and the fields turned to "is not", grouping and sub-grouping, ordering, completed issues, sub-issues, empty groups, display properties, collapsed groups; `load()` reads views older versions saved), saved in localStorage, plus the order the last list showed, which the issue stepper walks.

## Schema changes

A schema change is a new numbered file in `migrations/`, never an edit to an applied one. The tables have no foreign keys: rebuilding the issues table would cascade into them.

Status, priority, relation, label color, document color and event kind lists live in the Worker (`worker/issue-input.ts`, `worker/document-input.ts`, `worker/relations.ts`, `worker/events.ts`), and the store's types are derived from them. The migrations' CHECKs repeat them: `worker/schema.test.ts` applies every migration to an empty SQLite database and fails when a CHECK refuses a value the Worker uses, or the Inbox triggers stop telling the right people. A new status also needs its label, option and icon in `src/components/issues`.

SQLite can't change a CHECK, so changing one rebuilds the table. Copy `migrations/0003_in_review_status.sql` for `issues` (it keeps the label links and the number counter; carry over every column added since, like `parent_number`, `project_id` and `key_number`, and recreate the numbering triggers and `issues_by_key` from 0013) or `migrations/0012_sub_issues_and_relations.sql` for `issue_events` (it keeps the ids and recreates the Inbox triggers).
