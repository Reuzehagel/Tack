---
name: review
description: Hands a finished TCK change to Nick for review, as a pull request plus a comment on the issue that is the review, with sharp screenshots for a change in the app. Use once the change is committed with `pnpm check` passing, before setting the issue In Review.
---

# Review package

Nick reviews a change from Tack alone: what's different for the people and agents using it, shown, not the code. N is
the issue number, BRANCH your branch, PORT your dev server's (`.dev-port` after `pnpm worktree:setup`, else 5173).

## 1. Screenshots

Every screen and state the change touches, as a reviewer would click through it: open popups, dialogs, menus, hover
cards, empty and edge states (long names, many items), errors. Seed the local data you need for them. Shoot each
with `pnpm shots` (headless Edge, 2× pixels; the Browser pane's screenshots are too soft): it opens the page on your
dev server signed in as Ada, clicks each `--click` control by its text in order (the first on the page with that text),
and writes it at 1280 and 390, light and dark, to `shots/<path-and-clicks>-WIDTH-THEME.png`:

```sh
pnpm shots /issues/tck-1 --click High   # the priority picker, open
pnpm shots /issues/tck-1 --clip 'main aside'   # only the issue's sidebar, for a close-up
```

`--hover <text>` points at a control after the clicks, for a tooltip or hover card.
A state that needs typing, keys, or a click by selector or inside a region: a script in your scratchpad on `scripts/shots.ts`,
naming files the same way:

```ts
import { open } from 'file:///<repo, forward slashes>/scripts/shots.ts' // a file:// URL, so it works on Windows
for (const [width, theme] of [[1280, 'light'], [1280, 'dark'], [390, 'light'], [390, 'dark']] as const) {
  const page = await open({ width, theme })
  await page.goto('http://localhost:PORT/issues/tck-1')
  await page.click({ text: 'Ada Lovelace', within: 'main aside' })
  await page.hover({ text: 'Grace Hopper' })
  await page.shot(`shots/assignee-picker-${width}-${theme}.png`)
  await page.close()
}
```

Open each PNG and reshoot any that is cut
off, mid-animation or wrong. A change with nothing to see in the app (a script, a hook, a doc, an API, MCP tools)
still runs for real, on the dev server or tack.utilo.dev, and skips this step: the PR body says how it ran, and
the comment has no screenshots.

## 2. Pull request

`git push -u origin HEAD`, then `gh pr create --base main --title "<commit subject>" --body-file <file>`:

- `Fixes TCK-N` for your issue: a key in the title, the branch, or after close/fix/resolve/complete on the same line
  moves with the PR (In Review, then Done on merge). Any other key only links the PR to that issue, so follow-ups and
  related issues can be named plainly. Each linked issue shows the PR, and the deploy comments on it, so before
  `gh pr create` run `node scripts/worker-links.ts <file> --branch <branch>`: it prints the keys the body and branch
  link. Reword any you only meant as history (an issue number in prose, not a key).
- What it does and why in a few lines; what changed by area; how you checked it and what's unverified; follow-ups.
No reviewers, no auto-merge, never merge: Nick decides, and the merge goes through `pnpm merge <number>…`.

## 3. Friction

What got in your way: a tool, a doc, setup, a flaky test? Each real snag gets a Backlog issue labelled
`agent-friction`: `list_issues` with its words first, and when it's already filed, comment there instead. Either
way, say what it cost you: how often it hits (once, on every commit, in every session) and the minutes lost each time.
The next batch picks friction by those costs, so one with none stays in Backlog.

## 4. The comment on the issue

The comment on TCK-N is the review: Nick reads it and nothing else, and no document is made, for any change. It fits
on one screen, images aside, in plain words as told to a teammate (Writing for Nick in
`AGENTS.md`). No code, diffs, file lists or transcripts: the PR body carries the rest.

1. **What's different**: bullets, each something a person or agent notices: what they can do now, what looks or
   works differently, what got better. Biggest first.
2. **Screenshots**, for a change in the app: only the ones needed to show it, at 1280 light, each with a one-line caption
   of what to look at. `pnpm tack upload shots/<file>.png…` prints one `![name](/api/uploads/…)` line each; only those
   images show in Tack, and an upload nothing refers to is deleted after two days. The other sizes and themes stay on
   your disk, shot and opened in step 1: upload one only when it shows a problem worth Nick's eye, with a line saying
   which.
3. **Not checked**: a short list.
4. The PR link, and the friction issues by key (or "No friction").

A decision still open isn't written into the comment as prose: before handing over, ask Nick in your chat session when
he's there and comment his answer on the issue, or, working unattended, ask it on the issue with `ask` (your pick
first). A question you opened with `ask` that he then answered in chat, you close with `record_answer`. A blocking one
holds the PR out of Ready to merge in Tack until it's answered.

## 5. Done when

The PR is open, the comment is posted, every image in it shows on the issue's page, and the issue is In Review. Report
the PR URL.
