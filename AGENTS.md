# Tack

A simple issue tracker. Vite + React 19 + TypeScript SPA with TanStack Router, served by a Cloudflare Worker (`worker/index.ts`, configured in `cloudflare.config.ts`). Use the `cf` CLI, not Wrangler. Package manager: pnpm.

- `pnpm dev`: applies `migrations/` to the local database, then the dev server with the Worker (`cf dev`) on it; every `.claude/launch.json` entry runs it
- `pnpm db:migrate` / `pnpm db:seed`: apply `migrations/` (schema) or `db/seed/` (sample projects, issues and documents, dev only) to the local database. `pnpm db:migrate:remote` applies `migrations/` to Cloudflare's, and `pnpm db:pending` lists what it hasn't applied yet. A new schema change is a new numbered file in `migrations/`, never an edit to an applied one.
- `pnpm db:sql "<SQL>" [--remote]`: runs one statement on the local database (or Cloudflare's) and prints its rows.
- `pnpm check`: typecheck, lint (warnings fail it), format (`oxfmt --check`; `pnpm format` fixes it, as set in `.oxfmtrc.json`) and tests (Vitest, `*.test.ts(x)` under `src/`, `worker/`, `server/` and `scripts/`), with the API tests again on Miniflare (`pnpm test:workerd`), all at the same time, about 20 s on an idle machine; a step that fails prints its output. `pnpm oracles`: the oracle gap check; a full run that passes stamps the tree, which the hook and deploy then skip. The pre-commit hook runs the check and, when a `--source` file, an oracle test or the script changed, the gap check (only the changed lines' mutants unless the laws changed), and refuses changes to committed migrations and a new migration whose number another branch holds; a Claude hook formats and lints every file you edit.
- `pnpm dev-login`: after `db:seed`, gives sample user Ada a generated password and writes `.dev.vars` (that password on its first line, plus `SESSION_SECRET`); restart the dev server after. `pnpm dev` then signs you in as Ada with no login page (`DEV_AUTO_SIGN_IN` in `cloudflare.config.ts`, development mode and localhost only); set it to `''` to test signing in.
- `pnpm fake-github`: plays GitHub against the local dev server and database (pull requests on TCK-1, reviews, checks, pushes, merges, and a fake GitHub App with repositories for Settings → GitHub); run it bare for the commands. When it adds `GITHUB_WEBHOOK_SECRET` to `.dev.vars`, restart the dev server.
- `pnpm add-user` / `pnpm add-agent` `[--remote]`: add a person (the same email again sets a new password, the one way to reset someone else's) or an agent, a user with a token for the MCP server at `/api/mcp` (it prints the `claude mcp add` command). In the app, a fresh install makes its first account on the login page, and Settings → Members invites people.
- `pnpm build` / `pnpm run deploy` (runs `pnpm check`, unless the hook or `pnpm merge` already passed this exact tree (a stamp in the git dir, `scripts/gate-stamp.ts`), and, when the oracles' code or laws changed since the `deployed` tag, the full gap check, about 3 minutes; then migrates Cloudflare's database, deploys, moves the tag and ends with `deploy: live <sha>`; bare `pnpm deploy` is pnpm's own workspace command)
- Self-hosted instead of Cloudflare: `pnpm build`, then `pnpm start` (`server/node.ts`: the same Worker on Node, SQLite and uploads in `DATA_DIR`, migrations applied on start), or the `Dockerfile`. `pnpm add-user --self-hosted` (also `add-agent`, `db:sql`) works on its database. `server/platform.ts` rebuilds the bindings: a binding method the Worker starts using needs adding there. Read `docs/self-hosting.md` before changing either.
- Tack tracks itself: work lives as issues in the TCK project on tack.utilo.dev, through the `tack` MCP server. Before starting something, `list_issues` to see whether it's filed. Working on one: assign it to yourself and set it In Progress; put its key in each commit message, like `Fix the redirect (TCK-4)`, which shows the commit on the issue once pushed; hand it over with the `review` skill; when Nick says to merge, `pnpm merge <PR number>…` (never GitHub's button: nothing there checks the tree main gets), which merges only if the commit gate passes on the PRs squashed in order onto the latest main, one check for the lot, and when that fails merges the ones that pass and names the rest (`--dry-run` checks only); merging closes the issue (through the GitHub link), so once it's deployed, comment what's live and what you didn't check. Unfinished work you leave and a bug you find in passing each become a Backlog issue; an open question for Nick has 2 to 4 options, your pick first. When he is in your chat session, ask it there and comment his answer on the issue, so the decision has a record; working unattended, ask it on the issue with the MCP tool `ask`, and his answer shows there.

## Writing for Nick

Nick reads issue comments, review documents, the issues you file and your questions. Write them as a brief: only what he must decide, act on or know, such as what's ready, the link, what's unverified or a decision. Setup notes, how you probed something, retries and dead ends belong in the PR body or the commit message.

## App

- Pages: `src/routes/_app.tsx` is the shell (sidebar, new-issue dialog, `C` and `G`-then-key shortcuts, and the `<main>` landmark); pages inside it live in `src/routes/_app/`, the workspace settings and the design system preview under `/settings`.
- Composites live in `src/components/<surface>`: `issues`, `documents` and `shell`. Routes compose across surfaces; composites don't import another surface.
- Read `docs/app.md` before changing a page or a composite: what each surface holds and which file does what, plus documents, labels, projects, accounts and sign-in.
- Read `docs/data.md` before changing a route, a table, a store, the activity feed, the Inbox, image uploads or the GitHub webhook: D1 (binding `DB`) behind `worker/index.ts`, client stores in `src/data/`, what the activity records, how the Inbox triggers fill `notifications`, and how to rebuild a table to change a CHECK.
- Read the `design-system` skill before building any UI: its component index, conventions and rules.

## Checking your work

- In a git worktree, run `pnpm worktree:setup` first: its own install, local database, sample data and dev port, then `preview_start` the `tack-<port>` it prints. Port 5173 belongs to the main checkout (Nick's, or another session's): there, open http://localhost:5173 in the Browser pane rather than starting a second one, which Vite's lock refuses.
- After a visual change, `pnpm shots <path> [--click <text>]…` (e.g. `pnpm shots /issues/tck-1`): the page on this checkout's dev server at 390 and 1280 wide, light and dark, in `shots/`; open each PNG it prints.
- Run `pnpm` only from the project root (or with `-C <root>`). Run inside a package in `node_modules`, it installs that package's own dependencies there, including a second React, and the app goes blank with "Invalid hook call".
- After `pnpm add` or `pnpm remove`, restart the dev server. When a change doesn't show up or the page goes blank, read the console for "Outdated Optimize Dep" or a failed reload before debugging the code.
- Timing and animation checks need the Browser pane displayed (`tabs_context` says so): a hidden pane throttles frames and fakes snapping animations. ui-sdk ends popup and panel animations on its own timers, so sample frames at full speed instead of slowing `playbackRate`.
- Report what you saw running and what you didn't as two separate things. Anything you didn't look at is "unverified".

## Oracle tests

A Claude hook (`.claude/hooks/oracle-edit.mjs`) stops your first edit of an oracle-owned file in a session and sends you to `docs/oracles.md`: read it in full first. The `@tanstack/oracles` setup block lives there too.
