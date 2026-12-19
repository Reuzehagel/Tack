---
name: review
description: Hands a finished TCK change to Nick for review, as a pull request plus, for a change in the app, a short review document in Tack with sharp screenshots. Use once the change is committed with `pnpm check` passing, before setting the issue In Review.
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

A state that needs typing, hovering, keys, or a click by selector or inside a region: a script in your scratchpad on `scripts/shots.ts`,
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
still runs for real, on the dev server or tack.utilo.dev, and skips steps 1 and 4: the PR body says how it ran, and
the issue comment is the handover.

## 2. Pull request

`git push -u origin HEAD`, then `gh pr create --base main --title "<commit subject>" --body-file <file>`:

- `Fixes TCK-N` for your issue: a key in the title, the branch, or after close/fix/resolve/complete on the same line
  moves with the PR (In Review, then Done on merge). Any other key only links the PR to that issue, so follow-ups and
  related issues can be named plainly. Each linked issue shows the PR, and the deploy comments on it, so before
  `gh pr create` run `node scripts/worker-links.ts <file> --branch <branch>`: it prints the keys the body and branch
  link. Reword any you only meant as history (an issue number in prose, not a key).
- What it does and why in a few lines; what changed by area; how you checked it and what's unverified; follow-ups.
- Screenshots: a link to the review document, when there is one.

No reviewers, no auto-merge, never merge: Nick decides, and the merge goes through `pnpm merge <number>…`.

## 3. Friction

What got in your way: a tool, a doc, setup, a flaky test? Each real snag gets a Backlog issue labelled
`agent-friction`: `list_issues` with its words first, and when it's already filed, comment there instead. Either
way, say what it cost you: how often it hits (once, on every commit, in every session) and the minutes lost each time.
The next batch picks friction by those costs, so one with none stays in Backlog.

## 4. Review document in Tack

Only for a change someone sees or uses in the app; otherwise go to the comment at the end of this step.

Upload the screenshots: `pnpm tack upload shots/*.png` prints one `![name](/api/uploads/…)` line each. Only those
images show in Tack, and an upload nothing refers to is deleted after two days.

Write the document (`create_document` on the `tack` MCP server), titled `Review: TCK-N <title>`, with the plain page
icon (no `icon` or `color`), like every other review. Text fits on one screen
(under 2 000 characters, images aside), in plain words as told to a teammate. No code, diffs, file lists or transcripts.

1. **What's different**: 3–6 bullets, each something a person or agent notices: what they can do now, what looks or
   works differently, what got better. Biggest first.
2. **Screenshots**: the 2–5 that show it, at 1280 light, each with a one-line caption of what to look at. Then a
   section `More sizes and themes` with the rest, no text between them, in viewing order.
3. **Questions**, only if the issue has any: each from `questions` with the issue's key and `includeClosed`, one line
   apiece, open ones first: the question, then "waiting on Nick" (open) or the answer. A decision still open isn't
   written here as prose: before handing over, ask Nick in your chat session when he's there and comment his answer
   on the issue, or, working unattended, ask it on the issue with `ask` (your pick first). A question you opened with
   `ask` that he then answered in chat, you close with `record_answer`. A blocking one holds the PR out of Ready to
   merge in Tack until it's answered.
4. **Not checked**: a short list.
5. One line: the PR link and the branch.

Link it to the issue (`update_issue` with `documents`, keeping the ones already there), then comment on TCK-N: what's
ready, the PR link, the document link (`https://tack.utilo.dev/documents/<id>`) the two to four key screenshots,
and the friction issues by key (or "No friction"). With no document, the comment is the whole handover: what's ready
and what it lets someone do in two or three lines, the PR link, what's unverified, and the friction. The document and
the comment are briefs (Writing for Nick in `AGENTS.md`); the PR body carries the rest.

## 5. Done when

The PR is open, the comment is posted and the issue is In Review; for a change in the app, the document is linked to
the issue and every image in it loads (`pnpm tack check-doc <id>` says "all load"). Report the PR URL and the
document id if there is one.
