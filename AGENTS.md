# Tack

A simple issue tracker.
Vite + React 19 + TypeScript SPA with TanStack Router, served by a Cloudflare Worker (`worker/index.ts`, configured in `cloudflare.config.ts`).
Use the `cf` CLI, not Wrangler.
Package manager: pnpm.

Docs keep one sentence per line, so parallel branches conflict only on the sentence they both change.

- `pnpm dev`: applies `migrations/` to the local database, then the dev server with the Worker (`cf dev`) on it; every `.claude/launch.json` entry runs it.
- `pnpm db:migrate` / `pnpm db:seed`: apply `migrations/` (schema) or `db/seed/` (sample projects, issues and documents, dev only) to the local database.
  `pnpm db:migrate:remote` applies `migrations/` to Cloudflare's, and `pnpm db:pending` lists what it hasn't applied yet.
  A new schema change is a new numbered file in `migrations/` (`pnpm db:next` prints the next number free on every branch), never an edit to an applied one; then `pnpm exec vitest run worker/schema.test.ts -u` rewrites `db/schema.sql`.
- `pnpm db:sql "<SQL>" [--remote]`: runs one statement on the local database (or Cloudflare's) and prints its rows.
- `pnpm logs <from> <to>`: the live Worker's requests between two times (`2026-12-23T18:00Z`): time, method, path, status and Worker version, with codes in links left out.
- `pnpm check`: the commit gate (typecheck, lint, format and tests), about 35 s on a quiet machine and 90 s beside other heavy work; a pass stamps the tree, so the commit right after it skips the check.
  It first waits its turn behind a check in another worktree, so with other sessions working run it in the background, and `git commit` too, whose hook runs it: the wait can outlast a 2-minute command limit.
  `pnpm format` fixes formatting.
  `pnpm oracles`: the oracle gap check, over the files `scripts/oracles.json` lists.
  What the gate, the pre-commit and commit-msg hooks and CI each run: `docs/tooling.md`.
- `pnpm smoke`: builds the app and drives it in a headless browser, on its own port and database: what once lost people's text, then every page, for script errors and sideways scrolling, about 30 s on an idle machine.
  `pnpm merge` runs it on the merged result; run it yourself after a change to the editor, saving or navigation.
- A script that imports a `worker/` module is named `scripts/worker-*.ts`: `tsconfig.node.json` typechecks the rest of `scripts/` as Node code, which Worker code fails (extensionless imports, Worker types), and `tsconfig.worker-node.json` checks these instead.
- `pnpm dev-login`: after `db:seed`, gives sample user Ada a generated password and writes `.dev.vars` (that password on its first line, plus `SESSION_SECRET`); restart the dev server after.
  `pnpm dev` then signs you in as Ada with no login page (`DEV_AUTO_SIGN_IN` in `cloudflare.config.ts`, development mode and localhost only); set it to `''` to test signing in.
  Adding a dev-only setting: `cf dev` reads `.dev.vars` only into secrets (Local settings in `docs/tooling.md`).
- `pnpm fake-github`: plays GitHub against the local dev server and database (pull requests on TCK-1, reviews, checks, pushes, merges, and a fake GitHub App with repositories for Settings → GitHub); run it bare for the commands.
  When it adds `GITHUB_WEBHOOK_SECRET` to `.dev.vars`, restart the dev server.
  `pnpm webhook-catcher [port] [secret]`: receives agent webhooks from the dev server, printing each delivery's headers and body and whether its signature holds (by the secret given, else the local database's), and the URL to set in Settings → Agents.
- `pnpm add-user` / `pnpm add-agent "<name>"` `[--remote]`: add a person (the same email again sets a new password; `--admin` makes them an admin, as the first person always is) or an agent (the name is an argument; with no terminal and no name it fails with a usage line instead of waiting), a user with a token for the MCP server at `/api/mcp` (it prints the `claude mcp add` command).
  In the app, a fresh install makes its first account (an admin) on the login page, and in Settings → Members admins invite people and make password reset links.
- `pnpm backup export [file]` / `pnpm backup import <file>`: the whole Tack to one JSON file (the same as Settings → Export and import), or that file into an empty Tack; on this checkout's dev server, or `--url <address>` with `TACK_TOKEN` (from `pnpm add-agent`) for a deployed or self-hosted one.
  `pnpm backup linear <file.csv> <project key>` / `pnpm backup github <owner/name> <project key>` (`GITHUB_TOKEN` for a private repository): Linear's CSV export or a repository's issues into one project, beside what's there.
- `pnpm build` / `pnpm run deploy`: build, or pass the gate and ship to Cloudflare (bare `pnpm deploy` is pnpm's own workspace command); each deploy step: `docs/tooling.md`.
  When Nick says to hold the deploy, run `pnpm deploy:hold "<reason>"`: a hold said in one chat doesn't reach the other sessions.
  `pnpm deploy:release` lifts it, on his word only.
  A deploy that broke the live site: Rolling back a deploy in `docs/data.md`.
- Self-hosted instead of Cloudflare: `pnpm build`, then `pnpm start` (`server/node.ts`: the same Worker on Node, SQLite and uploads in `DATA_DIR`, migrations applied on start), or the `Dockerfile`.
  `pnpm add-user --self-hosted` (also `add-agent`, `db:sql`) works on its database.
  `server/platform.ts` rebuilds the bindings: a binding method the Worker starts using needs adding there.
  Read `docs/self-hosting.md` before changing either.
- Tack tracks itself: work lives as issues in the TCK project on tack.utilo.dev, through the `tack` MCP server.
  Before starting something, `list_issues` to see whether it's filed.
  Working on one: assign it to yourself and set it In Progress; put its key in each commit message, like `Fix the redirect (TCK-4)`, which shows the commit on the issue once pushed; hand it over with the `review` skill.
  When Nick says to merge, `pnpm merge <PR number>…`, never GitHub's button (how it checks the batch: Merging in `docs/tooling.md`).
  Only a last line `merge: done <sha>` means it merged.
  Merging closes the issue but ships nothing, so the session that merged then runs `pnpm run deploy`, from the main checkout on the merged main, unless Nick says to hold.
  Once it's deployed, and the deploy has commented what went live (partly live on an issue still open), comment only what you didn't check.
  Unfinished work you leave and a bug you find in passing each become a Backlog issue; an open question for Nick has 2 to 4 options, your pick first.
  When he is in your chat session (or a session relays your questions to him), ask it there, not with `ask`, and comment his answer on the issue, so the decision has a record; a question you already opened with `ask` that he answers in chat, you close with `record_answer` (his option or words, shown as relayed by you), or it stays open in his Inbox and holds the merge.
  Working unattended, ask it on the issue with the MCP tool `ask`, and his answer shows there; `wait` with the issue key blocks until it comes (call it again with its cursor while it times out).
- What got in your way (a tool, a doc, setup, a flaky test) becomes a Backlog issue labelled `agent-friction`, after `list_issues` for a duplicate.
  It says what the snag cost, as how often it hits (once, on every commit, in every session) and the minutes lost each time; when it's already filed, comment your own cost there instead, since the costs are what a batch ranks friction by.
  The `review` skill asks at hand-over, and work that ends without one files it before you stop.

## Writing for Nick

Nick reads issue comments, the issues you file and your questions.
Write them as a brief: only what he must decide, act on or know, such as what's ready, the link, what's unverified or a decision.
Setup notes, how you probed something, retries and dead ends belong in the PR body or the commit message.

## App

- Pages: `src/routes/_app.tsx` is the shell (sidebar, new-issue dialog, `C` and `G`-then-key shortcuts, and the `<main>` landmark); pages inside it live in `src/routes/_app/`, the workspace settings and the design system preview under `/settings`.
- Composites live in `src/components/<surface>`: `issues`, `documents` and `shell`.
  Routes compose across surfaces; composites don't import another surface.
- Read `docs/app.md` before changing a page or a composite: what each surface holds and which file does what, plus documents, labels, projects, accounts and sign-in.
- Before changing a route, a table, a store, the activity feed, the Inbox, image uploads or the GitHub webhook, read the sections of `docs/data.md` the change touches, not the whole file (`grep -n '^## ' docs/data.md` gives their lines): Routes (the route table, sessions, the agent 403, errors), GitHub link (the App, the webhook, pull requests, reviews, checks, commits), Agents and MCP (tokens, the MCP server, `wait`, agent webhooks), Projects (keys and rekeying), Activity (what `issue_events` records), Questions, Inbox (the triggers that fill `notifications`), Uploads, Client stores (`src/data/`), Schema changes, which every migration needs (numbering, `db/schema.sql`, rebuilding a table to change a CHECK, leaving the previous Worker working), and Rolling back a deploy.
- Read the `design-system` skill before building any UI: its component index, conventions and rules.

## Checking your work

- In a git worktree, run `pnpm worktree:setup` first: its own install, local database, sample data, dev port and git merge settings, 1–2 minutes (read meanwhile, edit once it ends), then `preview_start` the `tack-<port>` it prints.
  That entry runs the checkout holding the port, whichever one the session began in, and fails when none does.
  When `EnterWorktree` with a `name` refuses ("git metadata could not be resolved"), it has still made the worktree: call it again with that worktree's `path`.
  Port 5173 belongs to the main checkout (Nick's, or another session's): there, open http://localhost:5173 in the Browser pane rather than starting a second one, which Vite's lock refuses.
- After a visual change, `pnpm shots <path> [--click <text>]… [--hover <text>] [--clip <selector>]` (e.g. `pnpm shots /issues/tck-1`; `--click` matches a control's text, or its aria-label or title when it has none; `--hover` points at one after the clicks, for a tooltip or hover card; `--clip` shoots only the first element a CSS selector matches, and any popup open, for a review's close-up): the page on this checkout's dev server at 390 and 1280 wide, light and dark, in `shots/`, skipping with a line a width that hides a `--click` or `--hover` control; open each PNG it prints (the leading slash survives Git Bash).
- `pnpm align <path> <row selector> [--click <text>]…` (e.g. `pnpm align /issues "main .h-10"`): at 390 and 1280 wide, each matching row's icon center, text left edge and icon-to-text offset, and the rows that differ from most; exits 1 when any do.
  Run it after changing a row or list.
- Changing a hook or the gate (`.githooks`, `scripts/gate-stamp.ts`, `scripts/merge.ts`): only in a worktree, and read Changing a hook or the gate in `docs/tooling.md` first.
- Run `pnpm` only from the project root (or with `-C <root>`).
  Run inside a package in `node_modules`, it installs that package's own dependencies there, including a second React, and the app goes blank with "Invalid hook call".
- After `pnpm add` or `pnpm remove`, restart the dev server.
  When a change doesn't show up or the page goes blank, read the console for "Outdated Optimize Dep" or a failed reload before debugging the code.
- Timing and animation checks need the Browser pane displayed (`tabs_context` says so): a hidden pane throttles frames and fakes snapping animations.
  A session nobody has open can't display it: sample the frames in headless Edge instead, with a script on `open` from `scripts/shots.ts` (example in the `review` skill), and say so.
  ui-sdk ends popup and panel animations on its own timers, so sample frames at full speed instead of slowing `playbackRate`.
- Report what you saw running and what you didn't as two separate things.
  Anything you didn't look at is "unverified".

## Oracle tests

A Claude hook (`.claude/hooks/oracle-edit.mjs`) stops your first change of an oracle-owned file in a session (`pnpm oracles --owned` lists them), by Edit, Write or a Bash write, and sends you to `docs/oracles.md`: read it in full first, and the hook lets you through.
The `@tanstack/oracles` setup block lives there too.
