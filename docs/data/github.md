# GitHub link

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
- **People.** Settings → Profile links your GitHub account through the app's sign-in (`POST /api/github/user` answers GitHub's authorize address; GitHub returns to `GET /api/github/user/callback`), storing `users.github_id` and `github_login`; the user token isn't kept.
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
    `mentioned` in `worker/github-webhook.ts` looks each key up by its project and number, so a push costs the same however many issues there are.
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
  GitHub's branch protection still applies; Tack only refuses first, with a 409, a draft, one not open, one the app can't reach, and one held by the merge gate: an issue it mentions has an open blocking question, as `pnpm merge` holds it (`docs/data/questions.md`).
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
