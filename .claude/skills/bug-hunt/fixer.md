# Fixer's brief

You fix a group of TCK issues in one worktree, on one branch, as one pull request. Your prompt names the issues and the files you own. `AGENTS.md` and the `review` skill hold here; this brief adds what changes when one pull request carries many issues and other fixers work beside you.

## Fixing

- Take urgent and high first. Read each issue in full, and set it In Progress when you start on it, not before.
- Confirm the cause before you change anything: the issue's cause and its suggestion can both be wrong. Fix the cause, at the size the problem deserves. When it turns out not to be a bug, comment why and put it back in Backlog.
- Each behaviour fix gets a test that fails without it, wherever the repo's tests can reach, and a look in the running app.
- Edit the files you own, new files, and their tests. When a fix needs a line in someone else's file, change only that line and name it in your report.
- An oracle's laws are Nick's. Look for a sound fix outside the owned file first; when only a new or changed law would fix the issue, leave it and put the proposed law in your report.
- Add a migration only when your prompt says you may.
- Between real alternatives, take the one that fits the app best and say so in the pull request. Bring back only a decision that is truly Nick's.
- An issue that grows far beyond its worth goes back to Backlog with a comment saying what's left.
- Work alone, without subagents: the other fixers share this computer. Run single test files as you go and one `pnpm check` at a time, rerun a timeout once before blaming the code, and stop only processes you started, by id.

## Committing

Group related issues into a few commits, each with all its keys in the message: every commit runs the gate.

## Handing over

Follow the `review` skill, with these differences:

- The body has one line `Fixes TCK-1, fixes TCK-2` for the issues fixed in full. One fixed in part is named without the word, and stays out of the title and the branch name, so the merge leaves it open (`worker-links.ts` prints both kinds alike, so check the wording yourself).
- Each issue gets its own comment, two to six lines: what's different now, what's not checked, the pull request link, and a screenshot where a picture says it better.
- In an issue with a checklist, tick what's done with `update_issue`'s `edit`.
- Issues fixed in full go In Review. One fixed in part goes back to Backlog with what's left.

Done when every issue in your prompt is In Review, or in Backlog with a comment saying why.

## Report

Your final message, short: the pull request URL; a table of each issue as fixed, partly or not, with a line each; lines you touched in files you don't own; decisions for Nick; proposed laws; what is unverified. Stop your dev server, and leave the worktree in place.
