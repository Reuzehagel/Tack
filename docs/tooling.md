# Tooling

The commit gate, the hooks, CI, merging and deploying, and local settings.
AGENTS.md lists the commands; this is how they work.

## The commit gate

`pnpm check` runs typecheck, lint (warnings fail it), format (`oxfmt --check`; `pnpm format` fixes it, as set in `.oxfmtrc.json`) and tests (Vitest, `*.test.ts(x)` under `src/`, `worker/`, `server/` and `scripts/`), with the API tests again on Miniflare (`pnpm test:workerd`), all at the same time.
Its typecheck first regenerates the Worker types (`cf workers types`) and the route tree (`scripts/routes.ts`, with the Vite plugin's options), so a new page typechecks without the dev server.
It takes about 25 s on an idle machine and up to 90 s beside parallel sessions.
A step that fails prints its output.
Before the steps it fails on any tracked file with CRLF endings on disk, naming them: a checkout older than `.gitattributes` keeps CRLF, and then format and snapshot diffs look identical.
A pass stamps the tree (a stamp in the git dir, `scripts/gate-stamp.ts`), so the commit right after it skips the check.

`pnpm oracles` is the oracle gap check.
A full run that passes stamps the tree, which the hook and deploy then skip.

## Hooks

The pre-commit hook runs the check.
When a `--source` file, an oracle test or model (`*.oracle.model.ts`) or the script changed, it also runs the gap check: only the changed lines' mutants, unless the laws changed.
It refuses changes to committed migrations, and a new migration whose number another branch holds.

The commit-msg hook prints the issues the message and branch link, and warns about a key only the branch names (`scripts/worker-links.ts`).

A Claude hook formats and lints (warnings too) every file you change, with Edit, Write or a Bash command.

### Changing a hook or the gate

A worktree runs the main checkout's `.githooks` (its `core.hooksPath` is that absolute path), so a hook you changed on a branch never runs there on its own.
A branch checked out in the main checkout changes the gate for every running session.
So hook and gate changes (`.githooks`, `scripts/gate-stamp.ts`, `scripts/merge.ts`) are made in a worktree, and the main checkout stays on main, for `pnpm merge` and the deploy.
Try one with `git -c core.hooksPath=.githooks commit …` (or `push`), on a commit GitHub doesn't have yet: that's the case the real hook meets.

## CI

GitHub Actions (`.github/workflows/ci.yml`) runs `pnpm check` and the oracle gap check on every pull request and every push to main, on Linux, as the jobs `check` and `oracles`.
`oracles` always reports, and runs as much of the gap check as the hook would (`.githooks/oracles-since`):
none when nothing it measures changed, which it says;
the changed lines' mutants for a pull request that changes only `--source` code;
the full run when the laws changed or a push to main changed anything they measure.
Both show on the PR and the issue page.
`pnpm merge` still checks the batch squashed onto the latest main.

## Merging

`pnpm merge <PR number>…` merges only if the commit gate passes on the PRs squashed in order onto the latest main, one check for the lot.
When that fails, it merges the ones that pass and names the rest.
`--dry-run` checks only.
GitHub's merge button checks nothing about the tree main gets, so it's never used.
Merging closes the issue (through the GitHub link) but ships nothing.

## Deploying

`pnpm run deploy` (bare `pnpm deploy` is pnpm's own workspace command):

1. Runs `pnpm check`, unless the hook or `pnpm merge` already passed this exact tree (the gate stamp).
2. When the oracles' code or laws changed since the `deployed` tag, runs the full gap check, about 5 minutes.
3. Migrates Cloudflare's database and deploys (`scripts/cloudflare.ts`, which finds the database, bucket and custom domains by name, and creates what a fresh account lacks).
   A bare `cf deploy` would drop the domains: deploy only through this.
4. Moves the `deployed` tag and pushes it, then checks `/api/health`.
5. On tack.utilo.dev only, comments on each issue the shipped commits name since the last comments (`scripts/worker-deploy-comments.ts`; none when the same commit deploys again).
6. Ends with `deploy: live <sha>`.

`git log deployed..origin/main` lists what's merged and not live.
A deploy that broke the live site: Rolling back a deploy in `docs/data.md`.

## Local settings (`.dev.vars`)

`cf dev` reads `.dev.vars` only into secrets (`bindings.secret()` in `cloudflare.config.ts`, like `SESSION_SECRET`).
A text binding (`bindings.text(...)`) keeps the value the config gives it, even when `.dev.vars` sets the same name.
For a dev-only text setting, read it with `devVar('<NAME>')` in `cloudflare.config.ts`, development mode only, as `GITHUB_API_URL` does: `bindings.text(mode === 'development' ? devVar('GITHUB_API_URL') : '')`.
`devVar` reaches `fs` through `process.getBuiltinModule`, because `cf workers types` brings `cloudflare.config.ts` into the Worker's typecheck, which has no Node types: a plain `node:fs` import fails it.
Restart the dev server after changing `.dev.vars`.
