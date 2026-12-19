---
name: orchestrate
description: Runs a batch of TCK issues as parallel worktree sessions and lands them, from picking the batch to the deploy. Use when Nick asks for several issues to be worked at once in separate sessions.
---

# Orchestrate a batch

You are the coordinator: the sessions write the code, you choose what runs together, relay Nick's decisions, and land the result. Each step ends on its criterion.

## 1. Pick the batch

`list_issues` for open TCK issues, read each candidate (`get_issue`) and the code it names, and write down the files each will touch. A batch is issues whose file lists don't overlap:

- One owner per hot file: a route module in `worker/routes/`, `worker/mcp.ts`, `src/data/issues.ts`, a migration (two migrations in one batch collide on their number; `pnpm db:next` only sees what's pushed).
- AGENTS.md and `docs/*.md` hold one paragraph per line, so two sessions editing the same bullet conflict on all of it: one owner per bullet.
- A refactor that moves a file's code (a split, a rename) runs alone, never beside other work in that file.

`agent-friction` issues are picked by cost, not by age: each says how often the snag hits and the minutes it loses, and each repeat is a comment with its own cost. Take the ones that hit every session or commit, or that several sessions reported; one hit once for a few minutes, or with no cost written, stays in Backlog.

Done when every issue in the batch has its file list and no file or bullet has two owners. The rest wait for the next batch.

## 2. Start the sessions

One session per issue, each in its own worktree (`start_session` with `use_worktree: true`). The brief is short and points rather than restates: the issue key, the files it owns, "follow AGENTS.md, hand over with the `review` skill", and anything Nick decided in this chat that the issue doesn't say yet. AGENTS.md already carries the workflow (worktree setup, the commit gate, keys in commits); repeating it only adds a second copy to drift.

Done when each session is running and named on its issue's step in your task list.

## 3. Relay while they run

A session's question for Nick comes to you: ask Nick in this chat, with the session's options and its pick first, then send his answer back to that session (`SendMessage`) and record it on the issue. A question the session already opened with `ask` gets `record_answer` with his words, so it leaves his Inbox and stops holding the merge. One question, one ask: check the issue's `questions` before relaying, so Nick never answers the same thing twice.

Done when every session has reported its PR and review document, and no question in the batch is open.

## 4. Land it

Check each session's result yourself: its PR diff, its review document (`pnpm tack check-doc <id>`), its "Not checked" list. Then `pnpm merge <PR numbers…> --dry-run` on the whole batch, and give Nick the PRs, the review documents and the dry run's verdict.

On his yes, merge and deploy as two separate commands, each read by its exit code, never through a pipe that hides it (`| tail` exits 0 when the merge failed, and a redeploy of the old main followed once):

```sh
pnpm merge 81 82 83; echo "merge exit $?"
pnpm run deploy; echo "deploy exit $?"
```

Done when the merge names every PR merged and the deploy ends with `deploy: live <sha>` and exit 0. A PR the merge left out goes back to its session with the reason.

## 5. Close out

The deploy comments on each shipped issue. Look at what you can on the live site and comment only what's still unverified. Report to Nick in one table: issue, what changed, PR, review document. Then offer to archive the batch's sessions; archive them on his yes.

Archiving doesn't always take the worktree with it, and each holds its own `node_modules`. After the archive, `git worktree list` from the main checkout: for each of the batch's merged issues still listed, `git worktree remove <path>`. One that refuses has uncommitted or untracked work: leave it and tell Nick which, never `--force`. A worktree whose PR didn't merge stays.

Done when every issue in the batch is Done or back in Backlog with a comment saying what's left, and no merged issue's worktree is left in `git worktree list`.
