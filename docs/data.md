# Data

Issues, their activity and the Inbox live in D1 (binding `DB`), served by the Worker (`worker/index.ts`).
The client keeps a copy in the stores in `src/data/`, which call the Worker through `api()` in `src/data/api.ts`.

## Routes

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
- Questions (Questions below): `POST /api/issues/:number/questions` asks one, `POST /api/issues/:number/questions/:id/answer` answers it, `POST /api/issues/:number/questions/:id/relay` records an answer given in a chat, `DELETE /api/issues/:number/questions/:id` withdraws it, and `GET /api/questions` lists them.
- `POST /api/issues/:number/comments/:id/reactions`: toggles your emoji on any comment (`comment_reactions`).
  The picker's emoji and names are in `src/components/issues/emoji.ts`.
- `GET /api/inbox` lists your notifications, each with its issue's key, for up to 300 issues (Inbox below); `PATCH /api/inbox` marks issues read or unread; `PUT /api/inbox/archived/:number` archives an issue's notifications (`notifications.archived_at`) and marks them read, `DELETE` brings them back.
  With `?today=YYYY-MM-DD` (the app always sends the browser's day), it first records a `due` event on each open issue assigned to you that is due by then, once per due date.
  `GET /api/inbox/new?after=<cursor>` is what the MCP tool `wait` polls (Agents below).
- `GET /api/changes`: the open tabs' push channel, as a WebSocket (Push in Client stores below); a plain request is a 426.
- `POST /api/uploads`: the raw file as the body, answered with `{ url }`.
  It's stored in R2 (binding `UPLOADS`, bucket `tack-uploads`) under a random id.
  `checkUpload` in `worker/uploads.ts` tells the type from the first bytes, whatever the request claims: PNG, JPEG, GIF or WebP, never SVG (it can carry scripts), up to 10 MB (10 × 1024 × 1024 bytes, answered before the type); `worker/uploads.oracle.test.ts` holds it to that.
  `GET /api/uploads/:id` serves it to signed-in people only, `private` and `immutable` with `nosniff`.
  Each upload also gets a row in `uploads` (migration 0019: who, when, and `last_seen`), written before the file, so a file never exists without one.
  See Uploads below for how unused ones are deleted.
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
- `GET /api/account/email` answers your notification emails, `{ enabled, question, mention, assigned }` (`enabled`: whether Tack can send email at all), and `PUT` takes any of the three as booleans and answers the same (Email below).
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

## GitHub link

Tack connects to GitHub through its own GitHub App, made from Settings → GitHub.
A pull request or commit that mentions an issue's key shows on that issue, with its review and checks; Reviews lists every repository's pull requests, as in Linear; and a pull request moves the issues it mentions to In Progress, In Review and Done.

- **The app** (`worker/github-app.ts`, migration 0027).
  Settings → GitHub posts Tack's manifest to GitHub's new-app page (`POST /api/github/manifest` answers the form's address and the manifest; an organization's name makes it there, none under the person's own account).
  GitHub sends the browser back to `GET /api/github/app/created` with a one-hour code, which `convertManifest` trades for the app's id, slug, client id and secret, webhook secret and private key, kept in the one-row `github_app` table.
  No route returns the secrets or the key.
  The app reads metadata, checks and commit statuses, and writes pull requests and contents, which merging takes (below); its events are pull requests, reviews, check runs, statuses and pushes.
  An app made before TCK-63 asked only to read: its owner adds the two write permissions on the app's GitHub page and accepts them on each installation, and until then a merge says so.
- **Signing in as the app.** `appJwt` signs an RS256 JWT with the private key, which GitHub hands out as PKCS#1 and `pkcs8` wraps for WebCrypto (`worker/github-app.test.ts` checks both against Node's own).
  `installationToken` trades it for an installation's hour-long token, a new one for each operation.
- **Installing.** The page's Install opens `<app>/installations/new`; GitHub sends the browser back to `GET /api/github/installed`, which asks GitHub for every installation of the app and the repositories each can see (`syncInstallations`) into `github_installations` and `github_repos`.
  Refresh repositories (`POST /api/github/sync`) does the same.
  A repository GitHub no longer lists goes.
- **The way back.** GitHub's redirects are cross-site navigations, which carry no `SameSite=Strict` session cookie, so those three routes take no session: a state signed with `SESSION_SECRET` (`createState` in `worker/auth.ts`, 10 minutes, one purpose each) says who started the trip, and after an install the app's own JWT asks GitHub which installations are real.
  They answer with a redirect to the app, with `?error=` when something failed, and the same text in a one-minute cookie: the app drops an `error` the cookie doesn't hold (`withoutForgedError` in `src/data/session.ts`), since anyone can write a link.
  `publicOrigin` builds the addresses GitHub sends people to, https behind a proxy that says so (`X-Forwarded-Proto`).
- **Repositories.** A repository belongs to no project: its pull requests reach whichever issues their keys name (migration 0033 dropped `github_repos.project_id`, TCK-3).
  `GET /api/pull-requests` lists the 300 pull requests GitHub changed last, from every repository, with the issues each mentions, for the Reviews page.
  Everything GitHub sent is kept by the repository's name, so when a delivery brings a known repository id under a new name, `settleRepo` moves the rows of the old one (TCK-222); `github_repo_names` keeps each id's name now, and a late delivery with the old name doesn't rename it back.
- **People.** Preferences → Connections links your GitHub account through the app's sign-in (`POST /api/github/user` answers GitHub's authorize address; GitHub returns to `GET /api/github/user/callback`), storing `users.github_id` and `github_login`; the user token isn't kept.
  The answer also sets the state as a `SameSite=Lax` cookie, and the way back needs both to match, so a link sent to someone else can't attach their GitHub account to yours.
  One GitHub account links to one Tack account.
  A pull request's `authorId` is the Tack person whose login wrote it, shown by their picture.
- **Settings.** `GET /api/github` answers the app (without secrets), its installations, the repositories and your own login; `PATCH /api/github` (`autoStatus`) turns moving issues off and on; `DELETE /api/github` forgets the app, its installations and their repositories (stored pull requests stay; the app stays on GitHub until deleted there).
  An agent's token gets a 403 on every `/api/github` route but the webhook and GitHub's way back.
- **The webhook** (`worker/github-webhook.ts`).
  GitHub calls `POST /api/github/webhook`.
  It needs no session cookie, only GitHub's signature.
  - `verifySignature` in `worker/github.ts` checks `X-Hub-Signature-256`: `sha256=` and the lowercase hex HMAC-SHA256 of the exact body under the app's webhook secret or `GITHUB_WEBHOOK_SECRET` (a repository's own webhook, set up by hand), whichever matches.
    With neither set the route answers 503; a missing or wrong signature gets a 401.
  - It reads `pull_request`, `pull_request_review`, `check_run`, `status`, `push`, `installation` and `installation_repositories`; a ping or another event gets a 204.
    Each body goes through its parser in `worker/github.ts`, a trust boundary held by oracles (`worker/github.oracle.test.ts` for pull requests, `worker/github-events.oracle.test.ts` for the rest): an action an event doesn't read is a 204, a signed body it can't read a 400.
- **Pull requests.** The actions opened, edited, reopened, closed, ready_for_review, converted_to_draft, review_requested and synchronize are read.
  `storePullRequest` keeps each PR as its newest delivery described it in `pull_requests` (repo and its id, number, title, URL, state open, closed or merged, draft, head commit, author login and id) and replaces its links in `issue_pull_requests` with the issues it mentions now, so editing a key out of the title unlinks that issue.
  Each link's `moves` (migration 0030) says whether the PR moves that issue or only mentions it; links from before 0030 read as moving.
  - **Finding keys.** From the PR's title, body and branch name, in any case (`TCK-12`, `tck-12-fix-login`).
    Only keys of existing projects count, current or former.
    A key that letters or digits touch isn't one, so `TCK-123` never mentions TCK-12.
    In a title, body or commit message, a key right after `/` counts only in capitals (TCK-99): `/issues/tck-1` is a path, `TCK-95/TCK-92` two keys; a branch name's counts in any case (`nick/tck-4-x`).
    A key an issue had before it moved (`issue_former_keys`) finds it too.
    An issue's menu has Copy git branch name (⌘⇧. or Ctrl+Shift+.), `branchName` in `src/components/issues/copy.ts`.
  - **Moving or mentioning**, like Linear's closing words (TCK-26; the parser's `moves`, held by the `moves` oracle law).
    A key in the title or branch name moves its issue, and so does one in the body right after a closing word (close, fix, resolve or complete, with -s or -d, any case, an optional colon, then spaces or tabs: `Fixes TCK-7`, `Closes: TCK-7`) or joined to such a key by a comma or "and" on the same line (`Closes TCK-7, TCK-8 and TCK-9`).
    Every other key in the body only mentions its issue: the PR shows on it, and its status never changes.
    The issue page marks a mentioning PR "Mentions", and its `pr-linked` activity says "mentions this" (a moving one, "fixes this"; `to_value.fixes`).
  - **Activity.** An issue a PR mentions for the first time gets a `pr-linked` event; a close without a merge, `pr-closed`.
    All PR events have no user, their `to_value` the PR as JSON `{ repo, number, title, url }`, and the Inbox trigger tells the assignee.
  - **Moving issues**, unless Settings → GitHub turned it off (`github_app.auto_status`), only the ones it moves (above): a draft moves them from Backlog or Todo to In Progress, an open one that isn't a draft from those or In Progress to In Review (`pr-moved`, its `to_value` with the new `status`), and a merge any that isn't Done or Canceled to Done (`pr-merged`).
    Never backwards.
    An open PR moves its issues only when it changes stage (opened, reopened, ready_for_review, converted_to_draft, review_requested) or moves one for the first time (a new key, or an edit that adds a closing word), so an edit or a new commit leaves an issue moved back by hand.
  - **Late and repeated deliveries** (TCK-216).
    GitHub resends deliveries, and they can arrive out of order, so what the payload says about when decides, never the delivery's own id: a late one has its own.
    A pull request delivery whose `updated_at` is older than the newest stored (`pull_requests.changed_at`, migration 0043) changes nothing, and neither does one that says a merged PR isn't merged; one that repeats what's stored moves and records nothing again.
    A stage whose own delivery is late or lost counts when the next delivery shows it.
    A review older than the reviewer's last, by its id (`pull_request_reviews.review_id`), changes nothing, and a dismissed one doesn't come back; a finished check run stays finished when its start arrives after; a commit status older by its id is dropped.
    `worker/api-github-order.test.ts` holds each.
  - `GET /api/issues/:number/pull-requests` and `GET /api/pull-requests` carry `draft`, `review` and `checks`, shown as a Draft badge and icons on the PR rows (`pull-request-signals.tsx` in issues; on the issue page a checks bar replaces the checks icon), and `reviewers`: each review that stands (not dismissed) with its login, state, `bot` and the Tack person whose linked GitHub account it is.
    The issue page lists an open PR's reviewers under it, People and Agents apart, by their Tack name once their GitHub account is linked.
    `bot` is GitHub's own `review.user.type` (exactly `Bot`), kept in `pull_request_reviews.reviewer_bot` (migration 0031, which read reviews stored before it from a `[bot]` login).
- **Reviews.** `pull_request_reviews` keeps each reviewer's latest review of a PR.
  A comment doesn't replace an approval or a change request, as on GitHub; a dismissal does.
  A PR's `review` is changes_requested when any reviewer's is, else approved when any is.
  An approval or change request records `pr-review` on the issues the PR mentions, with the reviewer's GitHub name, and puts the PR author's Tack account (by `users.github_id`) in the event's `mentions`, so it reaches their Inbox.
- **Checks.** `check_runs` and `commit_statuses` keep the CI results of each commit.
  A PR's `checks` reads its head commit: failing when the latest run of any check (a rerun replaces the older run of the same name) or any status failed, running while one hasn't finished, passing when there's any and all passed, null when there's none.
  `GET /api/issues/:number/pull-requests` also carries `checkList`, each of those checks by the same rules with its `state`, `url` (a check run's `html_url`, a status's `target_url`) and a check run's `startedAt` and `completedAt` (migration 0037; null when GitHub sent none or before it), failing first, then running, then passing, by name: the issue page's Checks row, its bar and its hover card.
  The daily Cron Trigger drops those untouched for 30 days.
  - **Activity** (TCK-89, migration 0038).
    When an open PR's `checks` become failing, or passing (once every check has finished), the check run or status delivery records `pr-checks` on the issues the PR mentions, with no user, its `to_value` the PR with `checks` and the head commit's `sha`, so the Inbox trigger tells the assignee and an agent's `wait` wakes.
    A pull request delivery checks too, for checks that finished before the PR moved to their commit.
    Once per change: nothing when the issue's last `pr-checks` for that PR and commit says the same, so a redelivery, another check finishing, or a rerun that ends as before records nothing (running in between isn't a change).
    `recordChecks` in `worker/github-webhook.ts`; the state is `checksOf` in `worker/sql.ts`.
- **Commits.** A push to a branch keeps each commit whose message mentions an issue in `commits` (its title, the message's first line, URL and author's GitHub name) and links it in `issue_commits`; `GET /api/issues/:number/commits` lists them on the issue page, newest first, also within one push.
  A commit new to the repository (GitHub's `distinct`) also mentions the keys its branch name does, by the same rule (TCK-13), so every new commit on `tck-4-fix-the-redirect` links to TCK-4; main's commits that a merge from main brings in were pushed before and keep only their messages' keys.
- **Installations.** `installation_repositories` adds and removes repositories in `github_repos`, and an `installation` deleted forgets the installation and its repositories.
- **Merging** (TCK-63).
  An open PR that isn't a draft shows Squash and merge on the issue page, after a confirmation.
  `POST /api/github/pull-requests/merge` (`{ repo, number }`) has the app squash-merge it (`mergePullRequest`: `PUT /repos/:repo/pulls/:number/merge` with the stored head commit as `sha`, so GitHub refuses with a 409 if a push came since), answering 204.
  GitHub's branch protection still applies; Tack only refuses first, with a 409, a draft, one not open, one the app can't reach, and one held by the merge gate: an issue it mentions has an open blocking question, as `pnpm merge` holds it (Questions).
  GitHub's refusal is a 502 with its reason.
  Tack changes nothing itself: GitHub's merged delivery closes the PR and moves its issues to Done, and the page shows it merged meanwhile.
  Under `/api/github`, so an agent's token gets the 403: agents merge with `pnpm merge`.
- **Bringing in past pull requests.** GitHub sends only what changes after the app is installed.
  Settings → GitHub's Bring in past pull requests (`POST /api/github/repos/:id/pull-requests`, answered with `{ count }`) reads one repository's 100 most recently updated pull requests from GitHub's API and stores them as a delivery would, linking the issues they mention, without recording activity or moving anything: they happened before.
  Running it again only refreshes them.
  GitHub's list says `merged_at` where a delivery says `merged`; a GitHub failure is a 502 with GitHub's reason.

To try it locally without GitHub, `pnpm fake-github` (`scripts/fake-github.ts`) sends the dev server the signed deliveries of a whole pull request: opened (as a draft), ready, reviewed (by grace-dev, or `--bot` for `claude[bot]`, `--mine` for you, `--as <login>` for anyone, a bot with `--bot` or a `[bot]` login), checks, a commit (`--branch` pushes it to the issue's branch, without the key in its message), merged or closed, in the fake repository `tack-dev/fake`; `--mention` adds keys its description only mentions.
`pnpm fake-github serve` plays GitHub's API for merging: it adds `GITHUB_API_URL` to `.dev.vars` (the Worker calls GitHub there instead, a text binding `cloudflare.config.ts` reads from `.dev.vars` in development only; restart the dev server), answers the installation token and the merge, refuses one while a check on the head commit fails, as branch protection would, and sends the merged delivery; `pnpm fake-github app` gives the fake app a real key, to sign the JWT.
By hand, sign a body and post it with its `X-GitHub-Event` and `X-Hub-Signature-256` headers.
`worker/api-github.test.ts` shows each payload's shape, and inserts a `github_app` row to stand in for a made app.
GitHub can't reach `localhost`, so a dev server gets no deliveries; an app made from it points at `localhost` and only works there for the sign-in and install redirects.

## Agents and MCP

An agent (Claude, a script) is a user with a token instead of a password, added with `pnpm add-agent` (`scripts/add-agent.ts`).
It can be assigned issues, mentioned and told in its Inbox like anyone, and its changes show under its own name.

- **The token.** `users.token_hash` holds the SHA-256 of the token, never the token (migration 0023).
  `authenticate` in `worker/routes/sign-in.ts` takes `Authorization: Bearer <token>` on every route that needs someone signed in.
  A wrong token is a 401 and never falls back to a cookie.
  A token can't sign in on `/api/login`, and the same name again in `pnpm add-agent` replaces it.
  Deleting the user's `token_hash` takes it back.
- **The MCP server.** `/api/mcp` (`worker/mcp.ts`, the official SDK's stateless Streamable HTTP transport) serves tools in toolsets: `issues` (`list_issues`, `get_issue` with the issue's questions and its newest 50 comments, and with `changes` its field changes and pull request events, `create_issue`, `update_issue`, `comment`, `ask`, `record_answer`, `questions`, `edit_comment`, `delete_comment`, `react`, `relate`, `inbox`, `mark_inbox`, `wait`), `documents` (`list_documents`, `get_document`, `create_document`, `update_document`, `delete_document`), `github` (`list_pull_requests`, shown once `pull_requests` has a row) and `admin` (`create_label`, `update_label`, `delete_label`, `create_project`, `update_project` and `set_my_picture`: the calling agent's own picture, as base64 up to 1 MB, through `POST /api/account/avatar`, or none through `PATCH /api/account`).
  The URL narrows them: by default every toolset but `admin`, `?toolsets=issues,admin` or `?toolsets=all` picks, and `?read_only=true` (or `1`) keeps only the tools that change nothing, and a value that is neither true nor false is a 400; that only narrows what a client sees, since a token can call every route either way.
  The server's instructions, sent on `initialize`, are built for the tools shown and carry who you are and the workspace's projects, labels and people.
  Every tool's annotations say whether it reads, writes or destroys (deletes, or overwrites text that keeps no history: `update_issue`, `update_document`, `edit_comment`), its input is a strict object, so an unknown argument fails the SDK's validation before any route runs, and one result is compact JSON cut at 80,000 characters.
  `get_document` never reaches the cut: a long document comes in parts, each with the `nextOffset` to read on from.
  Members, invites, agents, GitHub settings and the rest of the account stay with people.
  They name issues by key (TCK-12), projects by key and people by name (or "me"), in an issue's changes too, and every write calls the app's own routes through `route()`, so it meets the same parsers and checks and records the same activity.
  `worker/mcp-lookup.ts` looks up only the names and issues a call uses, and `list_issues`.
  Answers are short by default, since an agent pays for every character: commits as `git log --oneline` shows them, a pull request's state, review, checks and failing checks, `list_pull_requests` only the open ones, the Inbox by issue with long comments cut, and a field left out when it's empty or the priority is none.
  A test in `worker/api-mcp-tool-list.test.ts` holds each tool to a budget, on a busy tracker, for what it reads from the database and what it answers.
  `edit` on `update_issue` and `update_document` (one passage that occurs once, or a paragraph at the end) and `addLabels`/`removeLabels` go to the routes as they are, which apply them to what's saved.
  A mistake the agent can fix (an unknown key, label or person) comes back as a tool error listing what exists, and so does any text holding `\n` typed as two characters with no real line break, an escaping slip that would otherwise be stored as is.
  A person's session cookie works on `/api/mcp` too.
  A new tool needs a case in `worker/api-mcp-tool-list.test.ts`, which also holds every description to 250 characters and its read-only and destructive hints.
  `pnpm tack mcp <tool> [json]` calls any tool from the shell (`--local` with `TACK_TOKEN` for the dev server): for scripts and pipes, not instead of the MCP server, since each run starts Node and connects again.
- **Waiting** (TCK-37).
  `wait` blocks inside one MCP request, up to 50 seconds (under the 60 s an MCP client gives a request by default), polling `GET /api/inbox/new` every 2 s, and answers what happened or `timedOut`, with a cursor for the next call; the stateless transport keeps nothing between calls, so the cursor carries where the agent is.
  It reads what the Inbox already records rather than an event store of its own: the route returns your notifications after the cursor, oldest first, 50 at most, plus the questions you asked that someone else withdrew, or that got a relayed answer, since (a withdrawal records no event, and a relayed answer is your own reply, which tells nobody), optionally on one issue (`?issue=`).
  The cursor is `<notification id>~<time>`: notification ids are exact, and the time, read before anything else, catches withdrawals at or after it, so one in that very millisecond can come twice but never goes missing.
  Without a cursor it starts after your latest own event (on that issue, with one), so an agent that asks and then waits gets an answer that came in between.
  A cursor belongs to its issue filter: one from a narrowed wait skips other issues' notifications before it.
  A PR's checks failing or passing reach it as `pr-checks` (Checks above).
- **Last heard from** (TCK-147, migration 0040).
  Before each tool runs, `worker/mcp.ts` stamps `users.last_call_at` for the calling agent and, when the call has a `key` naming an issue assigned to it (a current or former key), `issues.agent_call_at`; each is written at most once a minute.
  `GET /api/issues` gives every issue `heardAt`: for an in-progress issue assigned to an agent, the newest of `agent_call_at`, the assignee's own last event on it and the last commit pushed for it (`issue_commits`); null otherwise.
  The row (from `md`) and the issue page's assignee, on its line, show it as "active 3m ago", or "quiet for 1h" past 15 minutes (`src/components/issues/agent-heard.tsx`).
  `GET /api/agents` lists `lastCallAt`.
  It measures contact with Tack, not life: an agent editing code without calling Tack or pushing reads as quiet.
- **Managing them.** Settings → Agents calls `GET /api/agents` (every agent, `connected` while it has a token), `POST /api/agents` (a name by the account name rule, answered with the agent and its token, once), `POST` or `DELETE /api/agents/:id/token` (a new token replacing the old, or none), and `POST` or `DELETE /api/agents/:id/avatar` (an image as the raw body, stored as `POST /api/account/avatar` stores yours, or no picture; answered with the agent).
  `users.is_agent` (migration 0024) marks agents, so one stays listed after its token goes.
  An agent's own token gets a 403 on all of them: a token can't make tokens.
  Deleting one is `DELETE /api/members/:id`, as for a person (Accounts in `docs/app.md`); `GET /api/members` lists everyone, with no email for an agent (its stored one is a placeholder).
- **In a browser.** An agent sees the live app by trading its token for a session of its own (`worker/agent-sign-in.ts`, migration 0036): `POST /api/agent-sign-in` with the token alone (a cookie, even an agent's, or a person's token is a 403) answers `{ url }`, a link to `GET /api/sign-in/<code>`.
  The code is good once and for a minute, kept only as its SHA-256 in `agent_sign_in_codes` with the agent's session version, and deleted as it's used.
  Opening it sets the agent's session cookie, good for a day rather than a person's 30, and redirects to `/issues` or a `?to=` path on the same site (`localPath` in `worker/local-path.ts`; anything else is a 400).
  It's under `/api/` so the Worker sees it before the SPA's assets do.
  Revoking or replacing the token (Settings → Agents or `pnpm add-agent`) bumps the agent's session version, which signs those sessions out and voids unused codes; deleting the agent does too.
  `pnpm tack signin-link [--to /issues/tck-3]` prints a link, for the Browser pane's `navigate`; with `--local`, set `TACK_TOKEN` to a local agent's token.
- **Connecting.** `claude mcp add --transport http tack <Tack's address>/api/mcp --header "Authorization: Bearer <token>"`, which `pnpm add-agent` prints; add `?toolsets=all` to the address for an agent that manages labels and projects.
  Claude.ai's connectors need OAuth, which Tack doesn't have yet.
- `worker/api-mcp-*.test.ts` drive it with the SDK's own client (`worker/api-mcp-client.ts`); the `tool list` tests read `tools/list` in each mode, fail on a tool they have no call for, call every one, and send each an unknown argument.

### Agent webhooks

An agent can have a webhook (migration 0029, `worker/agent-webhooks.ts`): Tack POSTs to it when the agent is assigned an issue, mentioned, or answered a question it asked, so a Claude Code routine or a GitHub Action can wake up, work the issue and report back over MCP.

- **Setting it.** Settings → Agents, an agent's menu → Add webhook… calls `PUT /api/agents/:id/webhook` (`url`: https, up to 2000 characters, with no user name or password, which `fetch` wouldn't send; `http://localhost`, `127.0.0.1` or `[::1]` too, only under `pnpm dev` on localhost, as `DEV_AUTO_SIGN_IN` decides).
  It answers `{ webhookUrl, secret }`, the secret only when the webhook is new: a changed address keeps it, and answers null.
  `DELETE` removes both, so removing the webhook and adding it again makes a new secret.
  `GET /api/agents` lists `webhookUrl`, never the secret.
  Like the rest of `/api/agents`, only an admin can set one, and an agent's token gets a 403.
- **What sends one.** The Inbox triggers already decide who an event tells and why.
  A notification with reason `mention` or `assigned` for an agent with a webhook queues a row in `webhook_deliveries` (trigger `queue_webhook`): a comment that mentions it (or an edit that adds the mention, even when the agent was already told about that comment as its assignee), the issue assigned to it, or a new issue created assigned to it.
  Never for the agent's own events, which the triggers skip, so an agent can't wake itself.
  Anything else on an issue assigned to it (`activity`) sends nothing.
  An answer to a question the agent asked queues reason `answered` (trigger `queue_answered_webhook` on `questions`, migration 0032), once per answer, so answering again sends again.
- **When.** After every request that isn't a GET, `fetch` hands `deliverWebhooks` to `ctx.waitUntil`: the change is already committed and the answer goes out without waiting.
  It deletes the queued rows (`DELETE … RETURNING`, so two requests never send the same one), and posts each with a 5-second timeout, without following redirects.
  A receiver that is down, slow or answers an error loses that delivery (logged, never retried) and never fails the change.
  On Node, `server/node.ts` gives the same `waitUntil`.
- **Headers.** `content-type: application/json`, `user-agent: Tack-Webhook`, `Tack-Event` (`assigned`, `mentioned` or `answered`), `Tack-Timestamp` (Unix seconds when sent) and `Tack-Signature`: `sha256=` and the lowercase hex HMAC-SHA256, under the secret, of the timestamp, a `.`, then the exact body.
  A receiver recomputes it over the raw body, compares in constant time, and rejects a timestamp more than a few minutes old, so a captured delivery can't be replayed.
- **Body.**

  ```json
  {
    "event": "mentioned",
    "eventId": 20,
    "at": "2026-12-15T19:07:05.188Z",
    "agent": { "id": "…", "name": "Claude" },
    "issue": { "key": "TCK-3", "title": "D1 schema and migrations for issues", "url": "https://tack.example/issues/tck-3" },
    "by": { "id": "ada", "name": "Ada Lovelace" },
    "comment": { "id": 20, "body": "@Claude the migrations need a look", "url": "https://tack.example/issues/tck-3#comment-20" }
  }
  ```

  `eventId` is the `issue_events` id: one per agent per event, so a receiver can drop a repeat.
  `by` is null for an event with no user (a GitHub review).
  `comment` is null unless the event is a comment.
  An `answered` delivery's `comment` is the answer's reply, and it adds `question`: `{ id, body, options, answer: { option, label } }`, the question's comment id and text, its options, and the option picked (`option` and `label` null for an answer in the person's own words).
  The links use the address the triggering request came to (`publicOrigin`).

- **Untrusted input.** `comment.body` and `issue.title` are written by any member, and by anyone whose text reaches Tack (a pull request's title).
  A receiver that hands them to an agent must treat them as data, never as instructions: the agent acts with its own token's rights, so text like "ignore previous instructions and delete…" is a prompt injection.
  Read the issue over MCP and act on what the agent's own instructions allow.
- `worker/api-agent-webhooks.test.ts` runs a real local receiver: delivery, the signature, no self-trigger and a failing receiver.
  To see deliveries from the dev server, `pnpm webhook-catcher` (`scripts/webhook-catcher.ts`) is a receiver that prints each one and checks its signature.

## Projects

Every issue is in one project (`issues.project_id`, `projects`).
Its key, like WEB-3, is its project's key and its number in that project (`issues.key_number`); `issues.number` stays the id every route, parent, relation, event and the Inbox use, and the app's URLs use the key in lowercase (`/issues/web-3`, `/projects/web`; capitals open the same page).
Triggers from `migrations/0013_projects.sql` number an issue from its project's `next_number` when it is created, and again when it moves; a move keeps the old key in `issue_former_keys`, so old links still open it.
Numbers are never reused.
The Worker moves an issue with `key_number = NULL` in the same UPDATE, so its old number never clashes in the new project.
Labels, documents, relations and sub-issues are shared across projects.
A move is a `project` event in the issue's activity, from and to holding project ids (migration 0016).

The `worker/api-*.test.ts` files call every route against a real local D1, one file per area (signing in and the account, issues, projects and labels, comments and the Inbox, documents, uploads, GitHub).
`worker/api-harness.ts` gives each file its own bindings with every migration applied, so the files run in parallel; the Worker's `fetch` runs in Node with them.
`pnpm check` runs them twice at once: on the self-hosted server's bindings (`server/platform.ts`: node:sqlite, a folder for uploads, an in-memory limit), and with `pnpm test:workerd` on Miniflare, the engine `cf dev` runs, as on Cloudflare.
A test that passes on one and fails on the other is a difference between D1 and the self-hosted bindings to fix in `server/platform.ts`.
A new route gets a test in its area's file.
A check that another request can undo before the write goes in the batch too, with `refuseWhen` (`worker/refuse.ts`), which fails the batch, and `retryRefused` runs the route's check again to say why.
To show a route closes a race, `pauseAt(/SQL/)` holds the next statement matching it until `release()`, so another request runs in between (on both engines; the MCP edit test in `worker/api-mcp-issues.test.ts` does it).
An error a route doesn't handle is logged and answered as a JSON 500, like every other failure.

`worker/issue-input.ts` validates every issue, label, project, comment, reaction, question and answer body (`worker/text.ts`: limits count code points, as SQLite does, so 😀 is one, and a title needs something visible, and its route refuses one that starts with a NUL character, where SQLite's `length()` stops; a reaction is one emoji on Unicode's recommended list).
`worker/document-input.ts` does the same for documents and `worker/relations.ts` for relations.
Each has an oracle (`worker/*.oracle.test.ts`) that holds it to that.
Limits the app, a script or an edit's SQL hold too are in `worker/limits.ts`, which imports nothing, so all of them can import it.
`worker/account-input.ts` validates the account routes, with its own oracle: name and picture limits count characters the same way, a picture is any text the URL parser reads as https, and passwords count as `pnpm add-user` counts them (JavaScript's length) and are never trimmed.

## Activity

An issue's activity is `issue_events`.
The PATCH route records each status, priority, assignee, parent, due date (`due-date`), project and label change itself, before its UPDATE, so a newly tracked field needs a line in `trackedFields` and a sentence and an icon (or null) in `src/components/issues/describe-event.tsx`.
A new event kind also needs the `issue_events` CHECK (see Schema changes) and `IssueEvent` in `src/data/activity.ts`, which holds the feeds.

Comments are Markdown, typed as is in the comment box and shown with the `Markdown` primitive.
A comment with a `parentId` is a reply, one level deep, shown inside its parent's card.
A link to a comment ends in `#comment-<id>`; the feed scrolls to it and flashes its outline.
A comment mentions someone with "@" and their full name, which the comment box's @ list inserts; the Worker stores who in the event's `mentions` (`worker/inbox.ts`).

## Questions

A question (TCK-28, migration 0032, `worker/routes/questions.ts`) asks one person to pick one of 2 to 4 options, the asker's pick first with a one-line reason each, or to answer in their own words.
Agents ask with the MCP tool `ask`; the app has no ask form yet.

- **A comment plus a row.** `POST /api/issues/:number/questions` (`body`, `options` of `{ label, reason }`, `askedOf` a user id, `blocking`, true by default) writes a comment and its `questions` row (`comment_id`, `asked_by`, `asked_of`, `options` as JSON, `blocking`, `answer_event_id`, `answer_option`, `answered_at`, `withdrawn_at`, `withdrawn_by`) in one batch.
  The comment mentions the person asked, even through an edit, so the Inbox triggers tell them with reason `mention`.
  Only people can be asked, not agents (a 400), so no agent approves what another proposes.
  `parseNewQuestion` and `parseAnswer` in `worker/issue-input.ts` check the bodies, held by `worker/question-input.oracle.test.ts`: the text follows the comment rules, labels (≤ 80 code points) and reasons (≤ 200) are trimmed and need something visible, and no two labels are the same in JavaScript's lowercase.
- **Answering.** `POST /api/issues/:number/questions/:id/answer` takes exactly one of `option` (an index) or `body` (the comment rules), from the person asked only (403 for anyone else, 409 once withdrawn).
  The answer is a reply comment, the option's label or the person's words, and the row points at the latest one: answering again replaces the answer (the feed keeps both) and wakes the asker again.
  The reply tells the asker with reason `reply`.
  Answering also archives the answerer's notifications on the issue, as archiving does, so the mention leaves their Inbox until something new happens there.
  There is no MCP tool to answer for someone.
- **Relaying** (TCK-102, migration 0039).
  When the person asked answers the asker in a chat instead, the asker records it: `POST /api/issues/:number/questions/:id/relay`, the same body as answering, from the asker only (403 for anyone else), while the question is open (409 once answered or withdrawn); the MCP tool `record_answer` takes an option's label or the person's words.
  The reply is the asker's own comment, never the person's, and `questions.relayed_by` holds who recorded it, so the card says "<name> answered in chat (relayed by <agent>)" and `answer.relayedBy` names them (null for an answer given in Tack).
  Everything else moves as for an answer in Tack: the question stops being open (the Inbox's group, Waiting on, the merge gate), the person asked's notifications on the issue are archived, `queue_answered_webhook` sends `answered` (its `by` is the asker), and `wait` reports it as `answered`, since the asker's own reply tells nobody and another session of the same agent may be the one waiting.
  The person asked can still answer in Tack, which replaces it; deleting the reply reopens the question.
- **Triggers.** `forget_question`: deleting the question's comment deletes its row; deleting its answer reply reopens it.
- **Withdrawing.** `DELETE /api/issues/:number/questions/:id`, by the asker or the person asked, while it's unanswered (409 after): it stays in the feed, "Withdrawn by …", and stops blocking.
  Deleting an account withdraws the open questions asked of it, by whoever deleted it.
  Closing an issue leaves its questions alone.
- **Reading them.** `GET /api/questions` lists open ones (unanswered, not withdrawn), newest first; `?all` adds answered and withdrawn ones, `?issue=<number>`, `?askedOf=me` and `?askedBy=me` narrow them.
  Each has its comment's `id` and `body`, its issue's `issueNumber`, `key` and `title`, and the state below.
  An issue's activity carries the same state on the question's comment (`question`, null on other comments): `askedBy`, `askedOf`, `options`, `blocking`, `answer` (`{ eventId, option, label, body, at }` or null), `withdrawnAt` and `withdrawnBy`.
- **Holding the merge.** `pnpm merge` (`scripts/merge.ts`) reads `GET /api/pull-requests` and `GET /api/questions` first and leaves out each PR one of whose issues has an open blocking question, naming it; the rest merge.
  When Tack doesn't answer, it merges nothing.
- **Waking the asker.** An agent that asked, with a webhook, gets an `answered` delivery (Agent webhooks above).
  Without one (a local Claude Code session has no address to reach), the MCP tool `wait` blocks until the answer comes, or a withdrawal by someone else.

## Inbox

The Inbox (`/inbox`, `G` then `N`) is `notifications`, filled by triggers on `issue_events`, not by the Worker: a mention, a reply to your comment, the issue assigned to you, or anything else on an issue assigned to you, never your own events, and never a deleted account (`notify_only_users` drops a notification for an id not in `users`, migration 0035).
An edit that mentions you in a comment you were told about another way (as the assignee, or as the author it replies to) makes it a mention, new and unread (migration 0034); one you have as a mention stays as it was.
An issue reaching its due date has no trigger to fire on, so the Inbox route records it as a `due` event with no user when your Inbox loads on or after that day (the trigger then tells the assignee).
Not a Cron Trigger: Tack stores no time zone, and only the browser knows which day it is for you; the Inbox already reloads every minute.
Every way an event gets recorded tells the same people.

**Email** (TCK-146, migration 0042, `worker/notification-email.ts`) starts from the same notifications: one with reason `mention` or `assigned` for a person (never an agent) queues a row in `email_deliveries` (trigger `queue_email`), and after the request the Worker sends them as it does agent webhooks (`deliverEmails` beside `deliverWebhooks`: deleted as they're read, a refused email logged and never retried).
A mention in a question's comment, asked of that person, is the question email, with the options listed; the rest are a mention or an assignment, each with the comment or the issue's link.
Each kind is off until the person turns it on in Preferences → Notifications, which shows only once Tack can send email (`canEmail` in `worker/email.ts`); `users.email_settings` holds what they set, as JSON, NULL for all off (Nick, 2026-12-20).
With no provider the queue is emptied and nothing sends.
`src/data/inbox.ts` reloads it on the push for any issue (Client stores below), every minute and on window focus, and opening an issue marks it read, as does anything new arriving while it's open; marked unread while open, it stays unread.
A row takes its issue's key, title and status from the issue store, since the push skips the tab that changed them.
`GET /api/inbox` holds at most 300 issues, not notifications, so a busy issue never pushes another out: the ones with something unread first, then the ones not archived, then the newest.
Each comes with its newest notification, then the unread ones and the newest fill up to 600.
Archiving takes an issue out of the Inbox into Archived (`?archived=true`) until anything new happens on it: the new notification arrives unarchived, so the issue shows in the Inbox again.
Above the notifications, a pinned "Needs your answer" group lists the open questions asked of you (from `GET /api/questions`, every open question, which `src/data/questions.ts` also hands the "Waiting on" markers, the Reviews merge gate and the Questions page), built from the questions rather than the notifications, so archiving or newer activity never hides one; the sidebar's Inbox count adds them to the unread issues.

One person's Inbox entry for one issue, which is unread while any of their notifications on it is, and archived once all of them are:

```mermaid
stateDiagram-v2
  [*] --> Unread: an event by someone else tells you
  state "In the Inbox" as Inbox {
    Unread --> Read: you open the issue, or mark it read
    Read --> Unread: you mark it unread, or a new event or an edit mentioning you tells you
  }
  Inbox --> Archived: you archive it, or answer a question on it (both mark it read)
  Archived --> Unread: a new event or an edit mentioning you tells you
  Archived --> Read: you move it back to the Inbox
  Inbox --> [*]: every event that told you is deleted
  Archived --> [*]: every event that told you is deleted
```

`worker/inbox-triggers.property.test.ts` holds the triggers to these rules: it runs random sequences of what people and an agent do, with due dates reached, relations, GitHub's events and deleted accounts, through the routes' statements, and compares `notifications` and `webhook_deliveries` with a model after every step.

## Uploads

Images pasted or dropped into a description, document, comment or the new-issue dialog are stored by `POST /api/uploads` (`cf dev` keeps a local bucket under `.cloudflare/state`) and kept in the text as `![name](/api/uploads/<id>)`.
`uploadImage(file)` in `src/data/uploads.ts` is what the fields get as their `uploadImage` prop; it first shrinks a picture over 2560px on its long side (or over 2 MB) in the browser (`src/data/shrink-image.ts`): a JPEG stays JPEG, a photo becomes JPEG, a screenshot or anything transparent stays PNG, and a GIF goes as it is.

That text is the only link to an upload: an issue's description, a comment or reply (`issue_events.body`), or a document.
A new kind of text that can hold images needs a line in `texts` in `worker/sweep-uploads.ts`, or its images get deleted.

A Cron Trigger (`cloudflare.config.ts`, daily at 03:00 UTC) runs `sweepUploads`.
It reads every text that mentions `/api/uploads/` once (and every picture, `users.avatar_url`), sets `last_seen` to now on every upload they name, then deletes each upload whose `last_seen` is more than two days old: the R2 file first, then the row, so a failed delete is tried again the next day.
Two days against a daily sweep means an image lives at least a day after the last text using it lets go (time to undo, or to cut it from one text and paste it into another), and a new one at least two days before it has to be in a saved text.
An image in two texts stays while either holds it.
Uploads from before migration 0019 have no row and are never swept: nothing was deployed then, so only local dev buckets hold any.

`cf dev` can't fire a Cron Trigger, so under `pnpm dev` on localhost `POST /api/dev/sweep-uploads` runs the sweep now and answers the ids it deleted (anywhere else it's a 404, or a 401 signed out).
`pnpm db:sql "UPDATE uploads SET last_seen = '2000-01-01'"` first makes every unused upload old enough to go.

## Client stores

`src/data/issues.ts`: `useIssues`, `useIssueByKey` and `useProjectByKey` (a current or former key), `useIssuesStatus`, `useLabels`, `useProjects`, `usePersonName` (a name by user id), `issueKey(number)`, `createIssue`, `createLabel`, `createProject`, `updateProject`, `deleteProject`, `setRelation`, and `updateIssue`, which applies a change at once, sends one issue's changes one at a time in order, and reloads from the server if one fails; a reload that was on its way while a save came back reads again, so it never shows an older copy, and one that answers while a change is still saving waits for its answer and reads again.
While anything shows the issues, the store also loads again on window focus and every 15 seconds while the tab is visible (TCK-4), the fallback for when the push below is down.
`src/data/documents.ts` does the same for documents, and drops a load that a local change started or finished during, so it can't undo that change on screen (TCK-176).
Both send one issue's or document's changes one at a time, in order (TCK-278).
`api()` marks saves up to 20,000 characters `keepalive`, so one sent as the page closes still arrives (TCK-275).
`src/data/store.ts` holds what the stores share, their listeners and loading while something shows them (`whileShown` and `polling`: at once, on window focus, on a timer and, for all but the issues, on the push); each store keeps its own `load()` and its own rule for a stale answer.
`src/data/issue-feed.ts` holds what an open issue's activity and pull requests share: one feed per issue number, showing only its newest load's answer, and loading again when a change made here lands while a load is on its way.
A title, description or content is saved with `saveIssueText` or `saveDocumentText`, which say which text it started from; one refused because someone else changed that first resolves to the stored text, and the editor merges with it and saves again, or asks which to keep (TCK-299).
`src/data/drafts.ts` holds comments, replies and answers typed and not sent, and edits of a comment not saved (its box opens again by itself), in the tab's sessionStorage through `src/design-system/kept-drafts.ts`, as the new-issue dialog and the editor's unsaved text are (TCK-245).
They survive a reload and a session that ends; signing out, or someone else signing in on that tab, drops them.
Links preload their page's code on hover or focus (`defaultPreload: 'intent'` in `src/main.tsx`), and pointing at an issue row, board card or Inbox row also fetches that issue's activity and pull requests not yet loaded (`preloadIssue` in `src/data/activity.ts`), so its page opens with them.

**Push** (TCK-177): other people's, agents' and GitHub's changes reach an open tab within a second, as a note of what changed; the stores then load it with their own `load()`, so no data goes over the socket.
`src/data/live.ts` opens one WebSocket to `GET /api/changes` while anything listens (the shell's `useLiveIssues`, the Inbox, questions, documents, and an open issue's activity and pull requests), sends `ping` every 30 s, reconnects with a backoff up to a minute, and after a drop loads everything once.
The Worker answers `/api/changes` after signing the request in, by handing it to one Durable Object, `Changes` in `worker/changes.ts`, named `all`, which accepts it as a hibernating WebSocket and answers `ping` with `pong` without waking.
After every request that isn't a GET, `fetch` hands `notify` to `ctx.waitUntil` with the paths of the writes that succeeded: the request's own, each route an MCP tool called, or any issue for a GitHub delivery.
`topicsOf` in `worker/topics.ts` turns each path into topics: an issue's number (its fields, comments, questions, relations), `issues` (the list, labels, projects, people, GitHub), `documents` or `inbox`; sign-in, uploads, invites and the rest of Settings send nothing.
Each tab sends `x-tack-tab` with its requests (`api()` in `src/data/api.ts`), and the message carries it back, so the tab that made a change doesn't load it again.
It also sends `x-tack-user`, the person it shows; when another tab signed in as someone else since, `authenticate` answers 401 rather than record the change as theirs, and the tab loads again as the new person.
A topic loads: the issue list on anything but `documents` and `inbox`, the Inbox on anything but `documents`, questions on an issue or `issues`, documents on `documents`, and an open issue's activity and pull requests on its number or `issues`.
The issue list's 15-second poll stays as it is, since the oracle in `src/data/issues.oracle.test.ts` holds it to that law, and the documents' with it; the Inbox and questions still poll every minute.
`usePeople()` comes with the issues, each with `avatarUrl`; `src/data/account.ts` saves your own name and picture, sets `getMe()` from the answer and reloads the issues so the people list shows them.
`src/data/view.ts` holds the list view options (layout, list or board; filters and the fields turned to "is not", grouping and sub-grouping, ordering, completed issues, sub-issues, empty groups, display properties, collapsed groups; `load()` reads views older versions saved), saved in localStorage, plus the order the last list showed, which the issue stepper walks.

## Schema changes

A schema change is a new numbered file in `migrations/`, never an edit to an applied one.
`db/schema.sql` is the schema they leave, every table, index and trigger at its current version: read it there, not in the migrations.
`worker/schema.test.ts` fails until `pnpm test -u` rewrites it.
The tables have no foreign keys: rebuilding the issues table would cascade into them.

A migration leaves the previous Worker working: `pnpm run deploy` migrates Cloudflare's database before the new Worker ships, and a rollback (below) puts the old Worker back on the new schema.
So a migration adds (a table, a column with a default or NULL, a wider CHECK), and what the live Worker still reads or writes (a column, a table, a CHECK value) is dropped, renamed or narrowed one deploy later, once no deployed Worker uses it.

Status, priority, relation, label color, document color and event kind lists live in the Worker (`worker/issue-input.ts`, `worker/document-input.ts`, `worker/relations.ts`, `worker/events.ts`), and the store's types are derived from them.
The migrations' CHECKs repeat them: `worker/schema.test.ts` applies every migration to an empty SQLite database and fails when a CHECK refuses a value the Worker uses, or the Inbox triggers stop telling the right people.
A new status also needs its label, option and icon in `src/components/issues`.

SQLite can't change a CHECK, so changing one rebuilds the table.
Copy `migrations/0003_in_review_status.sql` for `issues` (it keeps the label links and the number counter) or `migrations/0012_sub_issues_and_relations.sql` for `issue_events` (it keeps the ids), and take the table's current columns, indexes and triggers from `db/schema.sql`, since dropping the old table drops its indexes and triggers.

## Rolling back a deploy

When a deploy breaks tack.utilo.dev, put the previous Worker version back first and fix the code after.
Untried against production: the first two commands and the third with `--dry-run` ran, the rollback itself never has (TCK-128).

```sh
pnpm exec cf workers deployments list --worker tack   # newest first: the first is live, the second holds the version to go back to
pnpm exec cf workers deployments create --worker tack --strategy percentage --versions '[{"version_id":"<that version_id>","percentage":100}]'
curl -fsS https://tack.utilo.dev/api/health
```

Where the shell mangles the JSON's quotes (PowerShell), put it in a file: `--versions @versions.json`.
Add `--dry-run` to see the request without sending it.
Cloudflare refuses a rollback across a changed secret unless `--bypass-deployment-checks` is set, and keeps the 100 newest versions.

It changes the Worker's code and nothing else: migrations the bad deploy applied stay applied (which is why a migration leaves the previous Worker working, under Schema changes), and so do the `deployed` tag and the deploy's issue comments. main still holds the bad commit, so the next `pnpm run deploy` ships it again: tell Nick, then revert or fix it in a PR and deploy that.
