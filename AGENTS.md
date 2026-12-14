# Tack

A simple issue tracker. Vite + React 19 + TypeScript SPA with TanStack Router, served by a Cloudflare Worker (`worker/index.ts`, configured in `cloudflare.config.ts`). Use the `cf` CLI, not Wrangler. Package manager: pnpm.

- `pnpm dev`: dev server with the Worker (`cf dev`), on a local copy of the D1 database
- `pnpm db:migrate` / `pnpm db:seed`: apply `migrations/` (schema) or `db/seed/` (sample projects, issues and documents, dev only) to the local database. `pnpm db:migrate:remote` applies `migrations/` to Cloudflare's, and `pnpm db:pending` lists what it hasn't applied yet. A new schema change is a new numbered file in `migrations/`, never an edit to an applied one.
- `pnpm db:sql "<SQL>" [--remote]`: runs one statement on the local database (or Cloudflare's) and prints its rows.
- `pnpm check`: typecheck, lint (warnings fail it), format (`oxfmt --check`; `pnpm format` fixes it, as set in `.oxfmtrc.json`) and tests (Vitest, `src/**/*.test.ts(x)` and `worker/**/*.test.ts`). `pnpm oracles`: the oracle gap check. The pre-commit hook runs both (the oracles only when a `--source` file, an oracle test or the script changed) and refuses changes to committed migrations, and a Claude hook formats and lints every file you edit.
- `pnpm dev-login`: after `db:seed`, gives sample user Ada a generated password and writes `.dev.vars` (that password on its first line, plus `SESSION_SECRET`); restart the dev server after. `pnpm dev` then signs you in as Ada with no login page (`DEV_AUTO_SIGN_IN` in `cloudflare.config.ts`, development mode and localhost only); set it to `''` to test signing in.
- `pnpm fake-github <command>`: plays GitHub against the running dev server (open a PR on TCK-1, mark it ready, review it, run its checks, push a commit, merge), sending the signed deliveries GitHub would, from a fake repository; run it with no command for the list. It signs with `GITHUB_WEBHOOK_SECRET` in `.dev.vars` (which `pnpm dev-login` writes, or it adds one: then restart the dev server). `--mine` opens a PR as Ada, linking her to a fake GitHub account, so it shows under Reviews → Created. `app` puts a fake GitHub App installed on 17 repositories in the local database (no dev server needed), for Settings → GitHub and a project's repositories dialog; `app --remove` takes it out.
- `pnpm add-user [--remote]`: prompts for email, name and password and adds the account to the local (or Cloudflare) database. The same email again sets a new name and password, the one way to reset someone else's. The app does the rest: a fresh install makes its first account on the login page, and Settings → Members invites people.
- `pnpm add-agent [--remote]`: prompts for a name (Claude) and adds an agent: a user with a token instead of a password, for the MCP server at `/api/mcp`. It prints the `claude mcp add` command with the token; the same name again replaces the token.
- `pnpm build` / `pnpm run deploy` (runs `pnpm check`, migrates Cloudflare's database, then deploys; bare `pnpm deploy` is pnpm's own workspace command)
- Self-hosted instead of Cloudflare: `pnpm build`, then `pnpm start` (`server/node.ts`: the same Worker on Node, SQLite and uploads in `DATA_DIR`, migrations applied on start), or the `Dockerfile`. `pnpm add-user --self-hosted` (also `add-agent`, `db:sql`) works on its database. `server/platform.ts` rebuilds the bindings: a binding method the Worker starts using needs adding there. Read `docs/self-hosting.md` before changing either.
- Tack tracks itself: work lives as issues in the TCK project on tack.utilo.dev, through the `tack` MCP server. Before starting something, `list_issues` to see whether it's filed. Working on one: assign it to yourself and set it In Progress; put its key in each commit message, like `Fix the redirect (TCK-4)`, which shows the commit on the issue once pushed; once it's deployed, set it Done with a comment saying what changed and what you didn't check. Unfinished work you leave, a bug you find in passing and an open question each become a Backlog issue. `docs/roadmap.md` records what was built and dropped before that, and the fragile spots.

## App

- Pages: `src/routes/_app.tsx` is the shell (sidebar, new-issue dialog, `C` and `G`-then-key shortcuts, and the `<main>` landmark); pages inside it live in `src/routes/_app/`, the workspace settings and the design system preview under `/settings`.
- Composites live in `src/components/<surface>`: `issues`, `documents` and `shell`. Routes compose across surfaces; composites don't import another surface.
- Read `docs/app.md` before changing a page or a composite: what each surface holds and which file does what, plus documents, labels, projects, accounts and sign-in.
- Read `docs/data.md` before changing a route, a table, a store, the activity feed, the Inbox, image uploads or the GitHub webhook: D1 (binding `DB`) behind `worker/index.ts`, client stores in `src/data/`, what the activity records, how the Inbox triggers fill `notifications`, and how to rebuild a table to change a CHECK.
- Read the `design-system` skill before building any UI: its component index, conventions and rules.

## Checking your work

- A dev server already on port 5173 (Nick's, or another session's) is the same app on the same local database: open http://localhost:5173 in the Browser pane rather than starting a second one, which Vite's lock refuses.
- The theme defaults to light, not the system's, so emulating dark does nothing: set localStorage `tack-color-scheme` to `dark` and reload, and remove it afterwards.
- After a visual change, open the page on the dev server and look at it at 390 and 1280 wide, in light and dark. Resizing reloads the page: wait for the tab title before a screenshot.
- Run `pnpm` only from the project root (or with `-C <root>`). Run inside a package in `node_modules`, it installs that package's own dependencies there, including a second React, and the app goes blank with "Invalid hook call".
- After `pnpm add` or `pnpm remove`, restart the dev server. When a change doesn't show up or the page goes blank, read the console for "Outdated Optimize Dep" or a failed reload before debugging the code.
- Timing and animation checks need the Browser pane displayed (`tabs_context` says so): a hidden pane throttles frames and fakes snapping animations. ui-sdk ends popup and panel animations on its own timers, so sample frames at full speed instead of slowing `playbackRate`.
- Report what you saw running and what you didn't as two separate things. Anything you didn't look at is "unverified".

## Oracle tests

Before you change code that `pnpm oracles` checks (the `--source` lists in `package.json`: the Worker's parsers of issue, inbox, document, relation, account and GitHub webhook bodies, the upload check, the document icon and the issue store's updates) or an `*.oracle.test.ts(x)` file, read `docs/oracles.md` in full: those laws belong to Nick, and the work goes oracle first. The `@tanstack/oracles` setup block lives there too.
