# Tooling

The commit gate, the hooks, CI, merging and deploying, and local settings.
AGENTS.md lists the commands; this is how they work.

## A new computer

`pnpm machine` (`scripts/machine.ts`) lists what this computer still needs, each with how to get it: Node, `sh`, a browser, the hooks, `.dev.vars`, and the sign-ins for GitHub, Cloudflare and tack.utilo.dev.
None of these travel with the repository, so run it first on a computer new to Tack, or when a command fails on only one.

`pnpm merge`, `pnpm run deploy` and `pnpm deploy:hold` work from any shell and whichever GitHub account is active (`prepareMachine`): they find the `sh` that came with Git, and use the signed-in account that owns `origin`.
A new script that starts `sh` or pushes calls `prepareMachine` first, and one that starts `pnpm` does it through a shell, since on Windows pnpm can be only a `pnpm.cmd`.

## The commit gate

`pnpm check` runs typecheck, lint (warnings fail it), format (`oxfmt --check`; `pnpm format` fixes it, as set in `.oxfmtrc.json`) and tests (Vitest, `*.test.ts(x)` under `src/`, `worker/`, `server/` and `scripts/`), with the API tests again on Miniflare (`pnpm test:workerd`), all at the same time.
Its typecheck first regenerates the Worker types (`cf workers types`) and the route tree (`scripts/routes.ts`, with the Vite plugin's options), so a new page typechecks without the dev server.
One check runs at a time across the worktrees, since several at once time out: another says it's waiting and starts when the first ends, or after 10 minutes.
Its own run takes about 35 s on an idle machine and about 90 s beside other heavy work, such as a gap check.
A step that fails prints its output.
Vitest hides what a passing test logs: `pnpm exec vitest run --silent=false <file>` shows it.
Before the steps it fails on any tracked file with CRLF endings on disk, naming them: a checkout older than `.gitattributes`, or a worktree the desktop app made, can have CRLF, and then format and snapshot diffs look identical.
`pnpm worktree:setup` rewrites those files with LF, except the ones with uncommitted changes, which it names.
A pass stamps the tree (a stamp in the git dir, `scripts/gate-stamp.ts`), so the commit right after it skips the check.

`pnpm oracles` is the oracle gap check.
A full run that passes stamps the tree, which the hook and deploy then skip.

## Hooks

The pre-commit hook runs the check.
When a `--source` file, an oracle test or model (`*.oracle.model.ts`) or `scripts/oracles.json` changed, it also runs the gap check: only the changed lines' mutants, unless the laws changed.
It refuses changes to committed migrations, and a new migration whose number another branch holds.

The commit-msg hook prints the issues the message and branch link, and warns about a key only the branch names (`scripts/worker-links.ts`).

A Claude hook formats and lints (warnings too) every file you change, with Edit, Write or a Bash command, except one that still holds conflict markers.
Run a trial merge with `git -c rerere.enabled=false merge …`: rerere remembers how each conflict was resolved, and every worktree shares what it learned.

### Changing a hook or the gate

Each checkout runs its own `.githooks` (`core.hooksPath` is that relative path, set by `prepare`), so a hook you change on a branch gates your own commits there and nobody else's.
Hook and gate changes (`.githooks`, `scripts/gate-stamp.ts`, `scripts/merge.ts`) are made in a worktree, and the main checkout stays on main, for `pnpm merge` and the deploy.
Try a push hook on a commit GitHub doesn't have yet: that's the case the real hook meets.

## CI

GitHub Actions (`.github/workflows/ci.yml`) runs `pnpm check` and the oracle gap check on every pull request and every push to main, on Linux, as the jobs `check` and `oracles`.
`oracles` always reports, and runs as much of the gap check as the hook would (`.githooks/oracles-since`):
none when nothing it measures changed, which it says;
the changed lines' mutants for a pull request that changes only `--source` code;
the full run when the laws changed or a push to main changed anything they measure.
Both show on the PR and the issue page.
`pnpm merge` still checks the batch squashed onto the latest main.

## Merging

`pnpm merge <PR number>…` merges only if the commit gate and `pnpm smoke` pass on the PRs squashed in order onto the latest main, one check for the lot.
When that fails, it merges the ones that pass and names the rest.
First it waits up to 10 minutes for the checks `main` requires on GitHub, and leaves out a PR whose check failed or still runs.
`--dry-run` checks only.
It refuses to start in a checkout whose `scripts/merge.ts` is behind main's.
GitHub's merge button checks nothing about the tree main gets, so it's never used.
Merging closes the issue (through the GitHub link) but ships nothing.

Its last line is the verdict, also when it crashes: `merge: done <sha>` (every PR given is merged, and main is at that commit), `merge: dry run passed, nothing merged`, or `merge: FAILED: <why>`, which names what did merge.
With none of these it was killed: check GitHub.
A Claude hook (`.claude/hooks/piped-merge.mjs`) refuses `pnpm merge` and `pnpm run deploy` in a pipe, whose exit code is the last command's.

`pnpm smoke` (`scripts/smoke.ts`) builds the checkout, serves it as self-hosted Tack on a free port with a database of its own in a temporary folder, and drives it in headless Edge or Chrome.
It checks what once lost people's text (a click in a description, Back after typing a title, someone else's edit), that a comment posts, and that every page opens at 1280 and 390 wide without script errors or sideways scrolling.
A serious bug that only a browser shows gets a check there (`behaviourChecks`), and a new page a line in `paths`.
It runs on Node and SQLite, not on Cloudflare's runtime, which `pnpm test:workerd` covers.
A pass stamps the tree, so the merge right after a dry run skips it.

## Deploying

`pnpm run deploy` (`scripts/deploy.ts`; bare `pnpm deploy` is pnpm's own workspace command) refuses while anything is uncommitted, then:

1. Runs `pnpm check`, unless the hook or `pnpm merge` already passed this exact tree (the gate stamp).
2. When the oracles' code or laws changed since the `deployed` tag, runs the full gap check, about 3 minutes.
3. Migrates Cloudflare's database and deploys (`scripts/cloudflare.ts`, which finds the database, bucket and custom domains by name, and creates what a fresh account lacks).
   A bare `cf deploy` would drop the domains: deploy only through this.
4. Moves the `deployed` tag and pushes it, then checks `/api/health`.
5. Opens the login page in headless Edge or Chrome until the version just built shows (`scripts/live-page.ts`), and fails when it hasn't after two minutes: the new version is deployed, but no issue is told and nothing says live.
   Without a browser it prints `SKIPPED` and carries on.
6. On tack.utilo.dev only, comments on each issue the shipped commits name since the last comments (`scripts/worker-deploy-comments.ts`; none when the same commit deploys again).
7. Ends with `deploy: live <sha>`.

For up to about a minute after a deploy, Cloudflare answers from the old and the new version at once, so a page of one can ask the other for a script it doesn't have and gets `index.html` instead (TCK-304).
The page then loads itself again until the two match (`loadAgain` in `index.html`), which step 5 waits for.

`git log deployed..origin/main` lists what's merged and not live.

`pnpm deploy:hold "<reason>"` holds tack.utilo.dev for every session and machine: a tag on GitHub, `deploy-hold`, that step 3 reads before it changes anything (`scripts/deploy-hold.ts`).
A held deploy refuses with the reason and the commits that wait, and `pnpm deploy:release` lifts it.

Any machine can deploy tack.utilo.dev: step 3 first takes the `deployed` tag and `refs/deploy/commented` (up to where the issues were told) from GitHub, and refuses a checkout without the commit that is live.
A `git pull` that stops with "would clobber existing tag" has a `deployed` tag from before another machine's deploy: `git fetch --tags --force`, then pull again.

A deploy that broke the live site: `docs/data/rolling-back.md`.
What the live site answered around a deploy, and from which version: `pnpm logs <from> <to>` (`scripts/logs.ts`), which says when it was cut off at the 2,000 events Cloudflare answers at once.

## Local settings (`.dev.vars`)

`cf dev` reads `.dev.vars` only into secrets (`bindings.secret()` in `cloudflare.config.ts`, like `SESSION_SECRET`).
A text binding (`bindings.text(...)`) keeps the value the config gives it, even when `.dev.vars` sets the same name.
For a dev-only text setting, read it with `devVar('<NAME>')` in `cloudflare.config.ts`, development mode only, as `GITHUB_API_URL` does: `bindings.text(mode === 'development' ? devVar('GITHUB_API_URL') : '')`.
`devVar` reaches `fs` through `process.getBuiltinModule`, because `cf workers types` brings `cloudflare.config.ts` into the Worker's typecheck, which has no Node types: a plain `node:fs` import fails it.
Restart the dev server after changing `.dev.vars`.
