---
name: orchestrate
description: Runs a batch of TCK issues as parallel worktree sessions and lands them, from picking the batch to the deploy. Use when Nick asks for several issues to be worked at once in separate sessions.
---

# Orchestrate a batch

You are the coordinator: the sessions write the code, you choose what runs together, relay Nick's decisions, and land the result. Each step ends on its criterion.

## 1. Pick the batch

`list_issues` for open TCK issues, read each candidate (`get_issue`) and the code it names, and write down the files each will touch. A batch is issues whose file lists don't overlap:

- One owner per hot file: a route module in `worker/routes/`, `worker/mcp.ts`, `src/data/issues.ts`, a migration (two migrations in one batch collide on their number; `pnpm db:next` only sees what's pushed).
- AGENTS.md and `docs/*.md` hold one sentence per line, so two sessions conflict only on a sentence they both change; a doc rewrite or reflow runs alone.
- A refactor that moves a file's code (a split, a rename) runs alone, never beside other work in that file.

`agent-friction` issues are picked by cost, not by age: each says how often the snag hits and the minutes it loses, and each repeat is a comment with its own cost. Take the ones that hit every session or commit, or that several sessions reported; one hit once for a few minutes, or with no cost written, stays in Backlog.

Settle the landing now, while Nick is here: whether passing PRs merge and deploy without another yes. "Land them" covers merging; ask about the deploy by name, since auto mode can still block it once he's away.

Done when every issue in the batch has its file list, no file or bullet has two owners, and you know what may land unasked. The rest wait for the next wave.

## 2. Start the sessions

One session per issue, each in its own worktree (`start_session` with `use_worktree: true`). The brief is short and points rather than restates: the issue key, the files it owns, "follow AGENTS.md, hand over with the `review` skill", and anything Nick decided in this chat that the issue doesn't say yet. AGENTS.md already carries the workflow (worktree setup, the commit gate, keys in commits); repeating it only adds a second copy to drift.

The app starts sessions only on a turn Nick's own message began, so propose the next wave's as cards (`own_initiative`) in this same turn. Each card's brief names the PRs it waits for, and says to start its branch from `origin/main` once they're merged.

Done when each session is running and named on its issue's step in your task list, and every later wave has its card.

## 3. Relay while they run

A session's question for Nick comes to you: ask Nick in this chat, with the session's options and its pick first, then send his answer back to that session (`SendMessage`) and record it on the issue. A question the session already opened with `ask` gets `record_answer` with his words, so it leaves his Inbox and stops holding the merge. One question, one ask: check the issue's `questions` before relaying, so Nick never answers the same thing twice.

Done when every session has reported its PR, and no question in the batch is open.

## 4. Land it

Check each session's result yourself: its PR diff and its hand-over comment on the issue (the screenshots, the "Not checked" list). Then `pnpm merge <PR numbers…> --dry-run` on the whole batch, and give Nick the PRs, the issues whose comments are the reviews, and the dry run's verdict.

On his yes, or the one from step 1, merge and deploy as two separate commands, each read by its exit code, never through a pipe that hides it (`| tail` exits 0 when the merge failed, and a redeploy of the old main followed once):

```sh
pnpm merge 81 82 83; echo "merge exit $?"
pnpm run deploy; echo "deploy exit $?"
```

When he says to hold, run `pnpm deploy:hold "<reason>"`, then merge without deploying: any other session's deploy ships all of main.

Done when the merge names every PR merged and the deploy ends with `deploy: live <sha>` and exit 0. A PR the merge left out goes back to its session with the reason.

## 5. Close out

The deploy comments on each shipped issue. Look at what you can on the live site and comment only what's still unverified. Report to Nick in one table: issue, what changed, PR. Then offer to archive the batch's sessions; archive them on his yes. Archiving a session gives its worktree back to the desktop app, which reuses the folders under `.claude/worktrees/`: never `git worktree remove` one.

Done when every issue in the batch is Done or back in Backlog with a comment saying what's left.
