---
name: bug-hunt
description: Tests the whole app with parallel sessions, files what they find as TCK issues, then fixes the ones Nick picks.
disable-model-invocation: true
---

# Bug hunt

You are the coordinator. Testers only find, you reproduce and file, fixers only fix, so a finding reaches the board once two agents have seen it. Each step ends on its criterion.

## 1. Split the app into areas

An area is something one tester can use hard in one sitting: a page with its dialogs and pickers, or a surface without a page, like the MCP server, the GitHub webhook, or import and export. Take them from the headings of `docs/app.md`, the files `docs/data.md` lists and the routes in `src/routes/`. Add areas that cut across pages: keyboard and screen reader, phone width, and two people editing at once. What Nick named when he started the hunt (an area, a number of testers) goes first; otherwise eight testers is what this computer carries.

Done when every route and every section of both docs belongs to one area, or is on a list of what this hunt leaves out.

## 2. Start the testers

One session per area, each in its own worktree (`start_session` with `use_worktree: true`). The prompt is the area, the areas beside it that others have, and "read `.claude/skills/bug-hunt/tester.md` first and follow it". The brief carries the rest.

Done when every area has a running tester. Tell Nick the areas and what is left out.

## 3. Reproduce

Follow each finding's steps yourself, on your own checkout's dev server, as the reports come in. Start with anything marked SERIOUS, and tell Nick about a security hole or lost data as soon as you have seen it happen. Check the cause in the code where the tester marked it a guess.

Done when every finding is one of: seen by you, documented design (drop it), or not reproduced (send the tester what you did and saw, once, and drop it if that settles nothing).

## 4. File

`list_issues` with the finding's words and `includeClosed`: one that is open gets your steps as a comment, and one that is done and back again gets a new issue naming the old key. The rest become Backlog issues:

- One issue per cause, so two testers' findings with the same cause are one issue.
- Small fixes in the same area share one issue, as a checklist.
- The title says what goes wrong for the person using it. The description has the steps, expected and actual, and the cause as `file:line` with whether you confirmed it. Set the priority from the severity you saw, not the one reported.

Done when every finding you reproduced has a key. Give Nick one table (key, title, priority, worst first), what nobody tested, and ask which to fix.

## 5. Fix what Nick picked

This is a batch: follow the `orchestrate` skill from its first step to its last, with two differences.

- A fixer takes several issues, on one branch and in one pull request. Group them by the files they touch, not by the area they were found in.
- The prompt is the issue keys, the files the fixer owns, whether it may add a migration (one fixer at most), and "read `.claude/skills/bug-hunt/fixer.md` first and follow it".

Done when `orchestrate` is, and every issue Nick picked is Done or in Backlog with a comment saying what's left.
