# Oracles

The oracle files hold the Worker's request-body parsers, its upload check (`worker/uploads.ts`), the issue store and the issue list to laws Nick approved.
The block below is written by `@tanstack/oracles`' setup: on an upgrade, replace everything between its markers here, not in AGENTS.md.

In Claude Code, start the gap check with `run_in_background` and read its log when it finishes: the app refuses `sleep` loops, so "read the new lines every few seconds" means checking the log whenever you are already waiting on something else.

When it runs: the pre-commit hook judges only the mutants on the lines a commit changed (`--diff-base HEAD --no-store`, about 30 s, most of it the unmutated baseline), or the full run when an oracle test, an oracle model (a file an oracle test imports that isn't a `--source` file, which must be named `*.oracle.model.ts` for the hooks to see it) or `scripts/oracles.json` changed; `pnpm run deploy` runs the full check when the code or laws changed since the last deploy (`.githooks/oracles-since deployed`).
`scripts/oracles.json` is the one home of what the check measures: the `--source` files, the options of the run, and `laws`, the pattern an oracle test's or model's name matches.
Three files with an oracle are left out of it on purpose: `src/data/issues.ts`, `src/data/store.ts` and `src/components/issues/list-view.ts` took 83% of a full run's work, so their oracle tests run in `pnpm check` but nothing checks that those tests catch every change (TCK-203).
`pnpm oracles` (`scripts/oracles.ts`) exits 1 unless its run ends `completed, 0 gaps` with no `baseline fail` line.
A full run (no arguments added) that ends with gaps judges them again with `--gaps-of` its output folder and `--no-store`, prints both counts (`oracles: the full run reported 48 gaps; 0 survive …`) and fails only on the gaps that survive; the hook's full run and deploy's are this same command.
A full run (no arguments added) that passes stamps the files on disk as a git tree (`scripts/gate-stamp.ts`): the hook and deploy skip the full run on a stamped tree, so a full run by hand before `git add -A` and the commit spares the hook's.
A file changed during the run leaves it unstamped, and it says so.
A partial run stays off the evidence store, so it can't leave the full run's reuse out of step, and `--daemon` needs the store, so it isn't used.

`pnpm oracles` is one run over every `--source` file, with the evidence store on: work an earlier run did on unchanged files can be reused, and a repeat run from the same terminal took about 30 s instead of about 3 minutes.
Reuse is not dependable between runs here (with nothing changed we saw all, about 60% and none of it reused, including in the hook), and `--audit-reuse 0.1` re-judges a tenth of the reused mutants from fresh runs and names any that differ.
A reusing run can report gaps that aren't there: the store files which tests reach a mutant by its number, and numbers run across the whole `--source` list, so a change that adds or removes mutants in one file shifts every number in the files after it, and those files' reused reach lands on the wrong mutants ("unreached" or "not-distinguished" gaps in files nobody changed; 12 of them after `worker/account-input.ts` gained 5 mutants, 2026-12-13, `@tanstack/oracles` 0.0.7).
A full `pnpm oracles` judges its gaps again that way itself (above), so a gap it fails on survived a run that reused nothing and is real.
After a run with other arguments, rerun with `--gaps-of <that run's output folder> --no-store` before acting on a gap in a file you didn't change.
Keep it one run: two runs over different `--source` lists in this package share one store, and the second reused the first's evidence and reported its mutants as never reached (`@tanstack/oracles` 0.0.5 to 0.0.7).
`--tsconfig` only picks the config for the advisory typecheck notes, and the default `tsconfig.json` reaches every oracle file through its references.
Those notes run the tool's own TypeScript 5, so the "9 TypeScript errors" they report are TypeScript 5 reading TypeScript 7 code; `pnpm check`'s typecheck is the one that counts.

"Red first" here means a recorded red run, not a red commit: the pre-commit hook runs the oracle tests and refuses one.
Record it with `pnpm oracles --diff-base HEAD --no-store` while production is as committed: with no changed `--source` lines it judges no mutants, so it is the baseline alone, about 40 s instead of the full run's 3 minutes, and its `baseline fail` line for the oracle file, with exit 1, is the red run.
Production you already changed goes aside for it with `git stash push -- <files>` (then `git stash pop`); don't edit production while any run goes, since it reads files as it reaches them.
Post the red run on the issue, then commit the oracle together with the code that turns it green.

Probe Worker code from a throwaway `worker/probe.test.ts` (plain `node` can't load its extensionless imports), run with `pnpm exec vitest run worker/probe.test.ts --silent=false`, then delete it.

<!-- BEGIN @tanstack/oracles (template 4) -->

## Oracle tests

This repository tests its design with `@tanstack/oracles`. An oracle
captures the code's design as laws and enforces them against an independent
model. Work oracle first, production second.

**Who owns what.** The laws belong to the people who maintain this
repository: what the code promises, the authority for each promise, and its
limits. Propose a law, but do not adopt or change one without their
approval. The production code that the oracles own is yours. Whenever you
change it, do a good job, not a minimal or lazy one: the fast, small,
elegant version, as an optimizing compiler for the oracle would write it.
Anything that keeps every oracle passing is allowed, so a big refactor is
fine when it makes the code better; the oracle is the review. Keep it in
proportion to the task: improve the code the work touches, and when you see
a larger win elsewhere, offer it instead of turning the task into a long
optimization project.

**How the work goes.**

- **Probe first.** Before you propose anything, call the real code with
  small scripts and show what they print. Every law and every finding comes
  with a probe that can be rerun.
- **Propose the laws, then build only the approved ones.** Each law is a
  "For every …" sentence with where its promise is written: the docs, a
  test, or a maintainer's decision. A question nobody has decided is fine:
  state it as a limit.
- **Red first, like TDD, but the oracle goes red.** A bug becomes a law and
  a history that fail on the unchanged code. Then fix production at once,
  and show the run going green.
- **Never weaken or quarantine an oracle:** no skip, no `test.fails`, no
  loosened expectation, no switch that turns a check off.
- **Build the strongest model the laws need.** Compare every observable
  result they speak about. The model states the rule a user relies on,
  never the code's algorithm, even when the docs describe that algorithm.
  Give each law a calibration: a wrong answer the check must reject.
- **Run the oracles only through the gap check, never Vitest alone.** It
  prints each test file's result first, then each gap as it is judged, and
  ends with one `oracle-gaps: done` line. A run
  can take minutes: start it in the background with output to a log at a
  path of its own (never a fixed path under `/tmp`), and read the new lines
  every few seconds, acting on a failure first. Stop a
  run only by the process ID you recorded, never by name.
- **Green is not done.** A gap is a change to the owned code that no law
  notices. There are no equivalent mutants: never call one equivalent.
  Widen the histories or the check until the oracle sees it, and keep going
  until a bug or a design question turns up.
- **Report classes of bugs:** the rule broken, and the measured share of
  generated inputs that break it. Never call one minor.

**Skills.**

- To explore an area of the code (or the whole repository), find where an
  oracle would help, or propose a new one, read
  `node_modules/@tanstack/oracles/skills/oracles-explore/SKILL.md` in full
  and follow it.
- Before you create or change an oracle, or change production code that an
  oracle owns, read `node_modules/@tanstack/oracles/skills/oracles-design/SKILL.md`
  in full and follow it.
- Before you review oracle work, read
  `node_modules/@tanstack/oracles/skills/oracles-review/SKILL.md` in full.
- Before you act on review findings, read
  `node_modules/@tanstack/oracles/skills/oracles-evaluate-review/SKILL.md` in
  full.
- Lint: not available here (typescript-eslint, which the oracle lint needs, does not support TypeScript 7 yet).
- Typecheck each oracle file after you edit it (Vitest strips types without
  checking them).
- Oracle files: `worker/*.oracle.test.ts` for the Worker's request-body parsers (issues, comments, questions and answers, in `question-input.oracle.test.ts`, the Inbox, documents, relations, the account, signing up, in `sign-up-input.oracle.test.ts`, and the GitHub webhook, in `github.oracle.test.ts` for pull requests and signatures and `github-events.oracle.test.ts` for reviews, check runs, statuses, pushes and installations, sharing the key model in `github-keys.oracle.model.ts`) and its upload check (`uploads.oracle.test.ts`), and `src/components/documents/document-icon.oracle.test.tsx` for the icon a document shows, `src/data/issues.oracle.test.ts` for the issue store's update queue and reload, and `src/components/issues/list-view.oracle.test.ts` for what the issue list shows (filters, "is not", Completed, the counts beside filter values, due states) and its orderings. Gap check: `pnpm oracles`, one run over every source listed in `scripts/oracles.json`.

<!-- END @tanstack/oracles -->
