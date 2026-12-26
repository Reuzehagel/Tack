# Routes

`worker/index.ts` answers health, the GitHub webhook and the routes that need no session (`signInRoutes` and `githubCallbacks`), signs the request in (`authenticate`), answers the MCP server and the push channel, then hands every other route to `route()`.
That runs `refusal` in `worker/routes/table.ts`, the agent 403 on `/api/agents`, `/api/invites`, `/api/members/:id` and `/api/github` and the admin 403 ("Only admins can …") on what `restricted` says, then the route table: each area's routes in `worker/routes/`, a list of `[method, path or pattern, handler]` (a pattern's groups are the handler's `params`).
Those prefixes start closed: a new route under one is for admins until `restricted` opens it.
Before any of that but health and the webhook, `fromAnotherOrigin` (`worker/cross-origin.ts`) answers 403 to a write from a page on another origin, by `Sec-Fetch-Site` or else `Origin`: `SameSite=Strict` still sends the session cookie from another address under the same domain.
A request with a token, or with neither header (a script), goes through.
No two routes match the same method and path, so their order doesn't matter.
A new route goes in its area's list:

- `sign-in.ts`: signing in and out, the first account, joining and password resets, and `authenticate`.
  `account.ts`: your own account.
  `members.ts`: members, invites and reset links.
  `dev.ts`: `devUser`, the local auto sign-in.
- `agents.ts`: agents, their tokens, webhooks and pictures.
- `issues.ts`: the issue list, an issue, its patch, relations and activity feed.
  `activity.ts`: reading `issue_events`, which issues, comments and the Inbox share.
- `comments.ts`: comments, comment search, reactions.
  `inbox.ts`: the Inbox and `/api/inbox/new`.
- `questions.ts`: asking, answering and withdrawing (their SQL, which the feed and the Inbox share, is `worker/questions.ts`).
- `pull-requests.ts`: an issue's pull requests and commits, and the Reviews page's list.
- `github.ts`: Settings → GitHub, linking your account and GitHub's way back.
- `labels.ts`, `projects.ts`, `documents.ts`, `uploads.ts` (`storeUpload` and the dev sweep too).

- `GET /api/issues`: every issue with its labels, documents, relations, `key` and `formerKeys`, plus the labels, the users and the projects.
  With the `x-tack-parts` header (`worker/issue-parts.ts`), which the app sends, it answers `parts` instead of `issues`: 100 issue numbers each, with a version, and no issues in a part whose version the tab already holds.
  A part's version is a row of `issue_parts` that triggers change in the transaction of any write that changes what the answer says of its issues (migration 0044), so a refresh reads only the parts that changed.
  An issue field that reads another table or column needs that table's `part_` triggers: a missed one leaves tabs showing the old issue, and `worker/issue-part-triggers.test.ts` fails on it.
- `GET /api/issues/:number`: one issue, shaped like an entry of that list.
- `POST /api/issues`: a new issue; it takes `labels`, `documents`, `parentNumber` and `projectId` too.
  Without `projectId` it goes to the first open (unarchived) project.
- An issue's `dueDate` is a day written YYYY-MM-DD, with no time or time zone, or null (`issues.due_date`, migration 0015).
  The app reads "today" from the browser's own calendar.
- An issue's `sortOrder` is its place in the list's Manual ordering, lower first (`issues.sort_order`, a REAL, migration 0021).
  A new issue without one goes above every other (the migration's trigger), so it tops its group.
  The app saves a drop as a number halfway between the new neighbors (`src/components/issues/manual-order.ts`) and renumbers the group one apart when they are too close.
  A `PATCH` of `sortOrder` alone isn't an edit: it leaves `updated_at` and records nothing.
- An issue's `completedAt` is when it last moved to done or canceled from an open status, null while open (`issues.completed_at`, migration 0022).
  Triggers set and clear it, so every route that changes a status keeps it right; done to canceled keeps the time.
  The list's Completed → Past week reads it.
- `PATCH /api/issues/:number`: a `labels` list replaces the issue's labels, a `documents` list of ids its linked documents (`issue_documents`).
  `parentNumber` makes it a sub-issue; the Worker refuses a parent that is the issue itself or below it.
  `projectId` moves it to another project.
  Instead of the whole value, `edit` (`{ old, new }`) changes one passage of the description, and `addLabels` / `removeLabels` single labels (both: removed); `PATCH /api/documents/:id` takes the same `edit` for its content.
  The Worker applies them in SQL (`worker/edit.ts`), so a change saved meanwhile is kept: `old` must occur exactly once (overlaps counted), `{ new }` alone adds a paragraph at the end, and the result must fit the field's limit, or it's a 400 and nothing changes.
  An issue's edit runs before the rest of its patch.
  Added labels count with those the issue has: more than 20 is a 400, unless the issue ends up with no more than it had.
- Either `PATCH` can say which stored text a new title, description or content started from, in the header `x-tack-base`: the field and a hash of that text (`worker/text-version.ts`), as the app does.
  Once the stored text is another, and not the one sent, it's a 409 with that text as `current`, and nothing changes; `checkBase` (`worker/base-text.ts`) checks it again inside the write's batch.
  Changes to other fields don't count, and without the header, as from agents, every save goes through.
- `POST /api/projects`: a new project, a name and a key (2 to 5 letters or digits, stored uppercase); a key already taken is a 409.
  A key is taken when another project has it or had it (`project_former_keys`), or an issue once had a key under it (`issue_former_keys`, like WEB-3 after WEB was deleted); a project may take its own old key back.
- `PATCH /api/projects/:id`: any of `name`, `key` and `archived` (true or false).
  A new key renames every issue key in the project, since keys are built from it: the old ones go to `issue_former_keys` and the project's old key to `project_former_keys`, so `/issues/web-3` and `/projects/web` still open them.
  Taking an old key back drops the former keys that are current again.
  The last open project can't be archived (409), and new issues without a `projectId` skip archived ones.
- `DELETE /api/projects/:id`: only a project with no issues (409 otherwise, so the app offers archiving), and never the last open one: new issues need a project to go to.
- `PUT` and `DELETE /api/issues/:number/relations/:other`: set or remove how two issues relate.
  A pair has one relation in `issue_relations`, stored once and read from either end by `worker/relations.ts`; both issues record the change.
- `POST /api/labels`: a new label takes the least-used color unless one is given.
  A name `.` or `..` is a 400, since a URL's path drops it.
  `PATCH /api/labels/:name` renames it (another label's name in any case, accents included, is a 409) or changes its color; `labels.name` is the key `issue_labels` points at with no `ON UPDATE`, so a rename adds the new label, moves the links and drops the old one in one batch.
  Past `labels` events keep the old name.
  `DELETE /api/labels/:name` takes it off every issue.
  The Labels page (`/settings/labels`) manages them; `updateLabel` and `deleteLabel` in `src/data/issues.ts` follow the change in the issues and the list's label filter.
- `GET /api/issues/:number/activity`, `POST /api/issues/:number/comments`, and `PATCH` and `DELETE /api/issues/:number/comments/:id` (your own only; deleting one deletes its replies).
  `GET /api/comments?q=` is ⌘K's comment search: the 50 newest comments and replies whose Markdown holds the text (case is ignored for ASCII only; not `LIKE`, whose pattern D1 limits to 50 bytes), as `{ issueNumber, body }`; `src/data/comment-search.ts` asks it 150 ms after typing pauses, and `searchIssues` keeps those whose words hold it.
- Questions (`docs/data/questions.md`): `POST /api/issues/:number/questions` asks one, `POST /api/issues/:number/questions/:id/answer` answers it, `POST /api/issues/:number/questions/:id/relay` records an answer given in a chat, `DELETE /api/issues/:number/questions/:id` withdraws it, and `GET /api/questions` lists them.
- `POST /api/issues/:number/comments/:id/reactions`: toggles your emoji on any comment (`comment_reactions`).
  The picker's emoji and names are in `src/components/issues/emoji.ts`.
- `GET /api/inbox` lists your notifications, each with its issue's key, for up to 300 issues (`docs/data/inbox.md`); `PATCH /api/inbox` marks issues read or unread; `PUT /api/inbox/archived/:number` archives an issue's notifications (`notifications.archived_at`) and marks them read, `DELETE` brings them back.
  With `?today=YYYY-MM-DD` (the app always sends the browser's day), it first records a `due` event on each open issue assigned to you that is due by then, once per due date.
  `GET /api/inbox/new?after=<cursor>` is what the MCP tool `wait` polls (`docs/data/agents.md`).
- `GET /api/changes`: the open tabs' push channel, as a WebSocket (Push in `docs/data/client-stores.md`); a plain request is a 426.
- `POST /api/uploads`: the raw file as the body, answered with `{ url }`.
  It's stored in R2 (binding `UPLOADS`, bucket `tack-uploads`) under a random id.
  `checkUpload` in `worker/uploads.ts` tells the type from the first bytes, whatever the request claims: PNG, JPEG, GIF or WebP, never SVG (it can carry scripts), up to 10 MB (10 × 1024 × 1024 bytes, answered before the type); `worker/uploads.oracle.test.ts` holds it to that.
  `GET /api/uploads/:id` serves it to signed-in people only, `private` and `immutable` with `nosniff`.
  Each upload also gets a row in `uploads` (migration 0019: who, when, and `last_seen`), written before the file, so a file never exists without one.
  See `docs/data/uploads.md` for how unused ones are deleted.
  `POST /api/account/avatar` stores a file the same way (`storeUpload` in `worker/routes/uploads.ts`) and makes it your picture, answering with you; `PATCH /api/account`'s `avatarUrl` stays an https link or null.
- `GET /api/export` and `POST /api/import` (`worker/routes/backup.ts`): the whole Tack as one JSON file, `{ tack: 1, exportedAt, tables, uploads }`, the rows of each table that holds work (people without passwords, tokens or webhooks; no Inbox, invites, sign-in codes, GitHub App or checks) and each upload's bytes in base64.
  Import takes it only while the Tack has no issues and no documents (409), and no one else here has an email in the file: it checks every table and column against this Tack's (a file from a newer Tack names the column), and every image as `POST /api/uploads` would, then empties those tables (a new Tack's first project, and any projects and labels made since) and loads the file in one batch.
  A file with no open project is refused.
  Settings asks first when there are projects or labels someone made.
  You become the person in the file with your email, keeping what the file leaves out (your password or token, admin role and email choices) and whether you're an agent, and a cookie keeps you signed in; done issues keep their `completedAt`, and the notifications the Inbox triggers made for old events are deleted.
  Agents can call both (`pnpm backup` runs on a token).
  New tables that hold work go in `tables` in that file; `worker/schema.test.ts` fails until a table is there or left out by name.
- `POST /api/import/linear` `{ project, csv }` and `POST /api/import/github` `{ project, repo, token? }` (`worker/routes/import-issues.ts`): another tracker's issues into one open project, named by id or key, on any Tack, beside what's there.
  Each source becomes a list of issues that `importIssues` adds in one batch, oldest first, with numbers it gives so parents and comments can point at them: fresh keys in the project, labels merged by name (any case), and the source's created, completed and comment dates.
  An issue over Tack's own limits is made to fit, so it can still be edited: a longer title or label is cut with "…", the full title and the labels past 20 go in the description, and a longer description or comment goes on in comments after it.
  People match accounts by GitHub login, email or name; anyone else is named in the text, and their issue or comment is the importer's.
  Each description ends with where it came from (Linear's ID, or a link to the GitHub issue), and the notifications and agent webhooks the triggers queued for the imported events are deleted.
  Linear: its CSV export's columns by name (ID and Title required), a team's status names mapped, and others by their Completed, Canceled and Started dates; a parent in the same file, unless the parents lead back to the issue; an ID missing or there twice refuses the file.
  GitHub: every page of the repository's issues and comments, without its pull requests; closed is Done, or Canceled when closed as not planned.
  It reads with the token given, else the GitHub App's when the repository is linked, else none (public repositories, 60 requests an hour); the token is not kept.
- `PATCH /api/account`: your own `name` (1–80 characters, something visible) and `avatarUrl` (`users.avatar_url`, an https URL up to 2000 characters, or null for the name's gradient).
  It answers with you, as `GET /api/session` does.
  The picture is a URL, not an upload: one column and no storage; an uploaded one could later set the same column to an R2 address.
- `POST /api/account/password`: `currentPassword` and `newPassword` (12 characters or more, as `pnpm add-user` asks).
  A wrong current password is a 403, never a 401, which the app reads as signed out.
  It shares sign-in's limit of 5 tries a minute, keyed by account.
  A change bumps `users.session_version` (migration 0017), which signs out every session the account has, and answers with a new cookie at the new version, so the browser that changed it stays signed in.
- `POST /api/account/sign-out-others`: the same bump and new cookie without a password change.
- `GET /api/account/email` answers your notification emails, `{ enabled, question, mention, assigned }` (`enabled`: whether Tack can send email at all), and `PUT` takes any of the three as booleans and answers the same (Email in `docs/data/inbox.md`).
  A cookie from before session versions has no version part and is refused.
- `GET /api/setup` answers `{ needed }`, true while no user has a password.
  `POST /api/setup` (`email`, `name`, `password`) makes that first account in one statement that checks it's still needed, so two at once can't both get in (409 after), and answers like `/api/login`, with a cookie.
  It and `POST /api/join` need no session and share sign-in's 5 tries a minute per IP.
- Invites (migration 0026, `invites`): `GET /api/invites`, `POST /api/invites` (`email`; answered once with the token and `sent`, whether it was emailed, with `emailError` when the provider refused, in which case the invite stands; which only its SHA-256 is kept of, like an agent's; the same email again replaces it; an email whose account can sign in, or an agent's, is a 409; one with a comma, bracket or the like, which no mail could reach, a 400), `DELETE /api/invites/:id`.
  Admins only; an agent's token gets a 403 on all three.
  `GET /api/join/:token` answers the invite's `{ email }`, or 404 once it's expired (7 days), revoked or used.
  `POST /api/join` (`token`, `name`, `password`) makes the account, or takes over one at that email that can't sign in yet (no password, not an agent), deletes the invite and signs it in.
  The invite to an email also goes when that account gets a password through a reset link, or is deleted.
  Names are saved as one line (`oneLine` in `worker/text.ts`): line breaks, control characters and right-to-left overrides go, since a name reaches an email's subject.
  `parseEmail` and `parseNewAccount` in `worker/account-input.ts` check these bodies, held by `worker/sign-up-input.oracle.test.ts`: an email is trimmed, one @ with something on each side, every character visible (no U+200B making a lookalike of another address), at most 254 code points; a name and password follow the account rules.
- Admins (migration 0041, `users.is_admin`): `GET /api/session` and `GET /api/members` answer `admin`.
  `PATCH /api/members/:id` (`{ admin }`) grants or takes the role: 400 for an agent, 409 when it would leave no admin who can sign in, checked in the same UPDATE; `DELETE /api/members/:id` refuses the same way.
- Reset links: `POST /api/members/:id/reset-link` (admins) answers `{ code }`, 400 for an agent.
  There is no table: the code is `<user id>.<session version>.<expires>.<signature>`, signed like a session cookie for a day (`createResetCode` in `worker/auth.ts`).
  `GET /api/reset/:code` answers `{ email }`; `POST /api/reset` (`code`, `password`, sign-in's rate limit) sets the password and bumps the session version in one UPDATE that checks the version, signing the browser in.
  So a link works once, and signing out everywhere or a new password ends it; either is a 404 after.
