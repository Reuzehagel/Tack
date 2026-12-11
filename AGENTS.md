# Tack

A simple issue tracker. Vite + React 19 + TypeScript SPA with TanStack Router, served by a Cloudflare Worker (`worker/index.ts`, configured in `cloudflare.config.ts`). Use the `cf` CLI, not Wrangler. Package manager: pnpm.

- `pnpm dev`: dev server with the Worker (`cf dev`), on a local copy of the D1 database
- `pnpm db:migrate` / `pnpm db:seed`: apply `migrations/` (schema) or `db/seed/` (sample issues and documents, dev only) to the local database. A new schema change is a new numbered file in `migrations/`, never an edit to an applied one.
- `pnpm check`: typecheck, lint and tests (Vitest, `src/**/*.test.ts(x)`). The pre-commit hook runs it, and a Claude hook lints every file you edit.
- `pnpm dev-login`: after `db:seed`, gives sample user Ada a generated password and writes `.dev.vars` (that password on its first line, plus `SESSION_SECRET`); restart the dev server after. `pnpm dev` then signs you in as Ada with no login page (`DEV_AUTO_SIGN_IN` in `cloudflare.config.ts`, development mode and localhost only); set it to `''` to test signing in.
- `pnpm add-user [--remote]`: prompts for email, name and password and adds the account to the local (or Cloudflare) database. The same email again sets a new name and password.
- `pnpm build` / `pnpm deploy`

## App

- Routes: `src/routes/_app.tsx` is the shell (sidebar, new-issue dialog, `C` and `G`-then-key shortcuts, and the `<main>` landmark). Below `md` the sidebar hides and a menu button opens it in a dialog. Each page names its browser tab through `PageHeader`'s `pageTitle`. Pages inside it live in `src/routes/_app/`. `/design-system` sits outside the shell.
- Composites by surface: `src/components/issues` (list, where rows are selected with their checkbox or `X` and a range with Shift, after which the selection bar and the right-click menu change all of them; row with its right-click menu, the stepper to the issue above or below with `J` and `K`, status and priority icons, labels with a colored dot, properties, sub-issues under the description, relations in the sidebar, `IssueLink` (one issue as a status, key and title link) for short lists of issues, the activity feed with comments (its sentences in `describe-event.tsx`, shared with the Inbox list), the Inbox list, the title edited in place, new-issue dialog), `src/components/documents` (the document list, and the linked-documents block on an issue page, which `linked-issues` in issues mirrors on a document page) and `src/components/shell` (sidebar with the command palette). `PageHeader` and `EditableText` live with issues but document pages use them too. Routes compose across surfaces; composites don't import another surface.
- Data: issues live in D1 (binding `DB`), served by `worker/index.ts` as `GET /api/issues` (issues plus labels), `POST /api/issues` (which takes `labels` and `documents` too), `PATCH /api/issues/:number` (a `labels` list replaces the issue's labels, a `documents` list of ids its linked documents, kept in `issue_documents`; `parentNumber` makes it a sub-issue, and the Worker refuses a parent that is the issue itself or below it), `PUT` and `DELETE /api/issues/:number/relations/:other` (sets or removes how two issues relate: one relation per pair in `issue_relations`, stored once and read from either end by `worker/relations.ts`, both issues recording the change) and `POST /api/labels` (a new label takes the least-used color unless one is given). An issue's activity lives in `issue_events`: `GET /api/issues/:number/activity`, `POST /api/issues/:number/comments`, and `PATCH` and `DELETE /api/issues/:number/comments/:id` (your own only; deleting one deletes its replies). A comment's text is Markdown, typed as is in the comment box and shown with the `Markdown` primitive. A comment with a `parentId` is a reply, one level deep, shown inside its parent's card. `POST /api/issues/:number/comments/:id/reactions` toggles your emoji on any comment (`comment_reactions`); the picker's emoji and names are in `src/components/issues/emoji.ts`. A link to a comment ends in `#comment-<id>`; the feed scrolls to it and flashes its outline. A comment mentions someone with "@" and their full name, which the comment box's @ list inserts; the Worker stores who in the event's `mentions` (`worker/inbox.ts`). The PATCH route records each status, priority, assignee, parent and label change there itself, so a newly tracked field needs a line in `trackedFields` and a sentence in `describe-event.tsx`. The Inbox (`/inbox`, `G` then `N`) is `notifications`, filled by triggers on `issue_events` in `migrations/0011_notifications.sql`, not by the Worker: a mention, a reply to your comment, the issue assigned to you, or anything else on an issue assigned to you, never your own events. `GET /api/inbox` lists yours; `PATCH /api/inbox` marks issues read or unread. `src/data/inbox.ts` reloads it every minute and on window focus, and opening an issue marks it read. `src/data/activity.ts` holds the feeds. `worker/issue-input.ts` validates every body (`worker/text.ts`: limits count characters as people do, so an emoji is one, and a title needs something visible); `worker/issue-input.oracle.test.ts` holds it to that. `src/data/issues.ts` is the client store: `useIssues`, `useIssue`, `useIssuesStatus`, `useLabels`, `createIssue`, `createLabel`, and `updateIssue`, which applies a change at once, sends one issue's changes one at a time in order, and reloads from the server if one fails. Status and priority lists are repeated in the store's types, the Worker and the migration's CHECKs: change all three together (a new status also needs its label, option and icon in `src/components/issues`). Changing a CHECK means rebuilding the table; copy `migrations/0003_in_review_status.sql` for issues (it keeps the label links and the number counter; carry over every column added since, like `parent_number`) or `migrations/0012_sub_issues_and_relations.sql` for `issue_events` (it recreates the Inbox triggers). Both stores call the Worker through `api()` in `src/data/api.ts`. `src/data/view.ts` holds the list view options (filters, grouping, ordering, completed issues, display properties, collapsed groups), saved in localStorage, plus the order the last list showed, which the issue stepper walks.
- Accounts: the `users` table, with no sign-up; `pnpm add-user` creates them. A user with no `password_hash` (the seeded Grace and Alan) can be assigned issues but can't sign in. Everyone shares one workspace and sees every issue. `issues.assignee_id` holds a user id, and the Worker rejects ids that aren't users.
- Sign-in: `worker/auth.ts` checks the password (PBKDF2) and sets a signed, HttpOnly session cookie holding the user id, valid for 30 days. The Worker looks the user up on every request, so deleting a user signs them out. Changing the `SESSION_SECRET` secret signs everyone out. Every `/api` route except `/api/health` and `/api/login` needs that cookie, and `/api/login` allows 5 tries a minute per IP. In the app, `src/data/session.ts` holds the signed-in user (`getMe()`), `_app.tsx` sends anyone signed out to `/login`, and any 401 from the API does the same. `usePeople()` lists every user for assignees.
- Documents: Markdown pages anyone can write, at `/documents` and `/documents/:id` (`G` then `O`). The `documents` table, `GET`/`POST /api/documents` and `PATCH`/`DELETE /api/documents/:id`, validated by `worker/document-input.ts`; the author is the signed-in user. `src/data/documents.ts` is their store, built like the issues one. A new document starts as "Untitled". Each has an icon and color picked from `src/components/documents/document-icons.ts` (the name is stored; an unknown name shows the plain page), and the Worker records who saved it last (`last_edited_by`), shown in the "Updated 2m ago" popover under the title.
- New issues: call `useNewIssue()(defaults)` from anywhere in the shell to open the dialog prefilled, as the group "+" buttons do.

## Design system

Read the `design-system` skill before building any UI.
Primitives live in `src/design-system/components`. Composites live in `src/components/<surface>`. Pages live in `src/routes`.
Check the index below before building or choosing a component. Lint enforces the system's mechanical rules (imports, `className` placement, tokens, ui-sdk wrapping), and each message names the fix.

Icons are Heroicons 16px solid: `import { InboxIcon } from '@heroicons/react/16/solid'`. Pass them as children with `aria-hidden="true"`; the parent primitive sizes them.

### Actions

- Button: runs an action; `render={<Link />}` to navigate. `variant` primary, secondary, ghost, danger, tag (a label that opens a menu, reading like Badge, or a toggle like a reaction, accent while `aria-pressed`); `size` sm, md, lg (a page's own icon, like a document's). An `aria-label` with only an icon inside makes it a square icon button. `@/design-system/components/button`
- Menu: a list of actions from a trigger or a right-click. Parts: `Menu`, `MenuTrigger` or `MenuContextTrigger`, `MenuContent`, `MenuItem`, `MenuCheckboxItem` (a toggle that keeps the menu open with `closeOnSelect={false}`), `MenuRadioGroup` and `MenuRadioItem` (pick one value, checked at the end), `MenuSub`, `MenuSubTrigger`, `MenuSubContent` (a submenu), `MenuGroup`, `MenuGroupLabel`, `MenuSeparator`. Use Dialog for anything that needs typing or confirming, CommandPalette for app-wide search. `@/design-system/components/menu`
- CommandPalette: the ⌘K search over every action, in groups with icons and key hints. Props: `trigger`, `groups`, `onAction`. Use Menu for actions on one thing. `@/design-system/components/command-palette`

### Overlays

- Dialog: a modal for focused work or a confirmation. Parts: `Dialog`, `DialogTrigger`, `DialogContent` (`size` sm, md, lg), `DialogTitle`, `DialogDescription`, `DialogClose`. Use Menu for a quick choice of actions. `@/design-system/components/dialog`
- Popover: a small non-modal panel anchored to a trigger, for details or a short form. Parts: `Popover`, `PopoverTrigger`, `PopoverContent`, `PopoverTitle`, `PopoverDescription`, `PopoverClose`. Use Tooltip for plain text, Menu for a list of actions. `@/design-system/components/popover`
- Tooltip: a short plain-text hint on hover or focus, with an optional shortcut. Parts: `Tooltip`, `TooltipTrigger`, `TooltipContent`, `TooltipShortcut`. Nothing interactive inside: use a Popover for that. `@/design-system/components/tooltip`
- Toast: a brief message after an action, with an optional undo. Call `toast(title, { description, action })`; the provider renders them. `@/design-system/components/toast`

### Forms

- Input: one line of text. Use Textarea for more than one line. `@/design-system/components/input`
- Textarea: multi-line text that grows with its content. `variant` field (boxed, forms), plain (no box, inside a Card that frames it, like the comment box) or heading (a page title that reads as plain text, with no hover background or focus ring; the issues surface wraps it in `EditableText`, which saves on blur). `mentions` (people as `{ value, label }`) makes typing @ list them, and choosing one inserts "@" and the name. Use Input for one line in a form, RichTextEditor for formatted text. `@/design-system/components/textarea`
- Select: picks one option from a short fixed list. Props: `label`, `items` of `{ value, label, icon? }`, `value` or `defaultValue`, `onValueChange`; `variant` field (boxed, for forms) or ghost (plain text until hovered, for property lists). Use Combobox once the list needs search. `@/design-system/components/select`
- Combobox: picks one option from a long list, with search inside the popup, like an assignee picker. Same props as Select plus `emptyText`, a third `variant` icon (only the chosen icon, for editing inside a list row), and a `shortcut` key per option that picks it while the search is empty. `MultiCombobox` from the same file picks any number, like labels: `value` is a list, `children` is what the trigger shows, `variant` ghost or icon (a "+" named by `triggerLabel`), `shortcut` opens it with a key, `defaultOpen` opens it as it appears (after a menu item asked for it), `anchor` opens the list beside a steady element when the trigger moves, and `onCreate` adds a "Create …" row for text no option matches. Use Select for a short fixed list. `@/design-system/components/combobox`
- RichTextEditor: formatted text stored as Markdown, edited in place. Select text for a formatting toolbar (text style, lists, bold, italic, strikethrough, code, link), type `/` for blocks, or type Markdown shortcuts like `#` and `-`. Props: `label`, `value` (Markdown), `onCommit` (runs 3 seconds after typing stops, or on blur, when the text changed; resolve `true` to show "Saved"), `placeholder`. Use Textarea for plain text. `@/design-system/components/rich-text-editor`
- SegmentedControl: picks one of two to five views or modes, all visible at once. Parts: `SegmentedControl`, `SegmentedControlItem`. Use Select for more options. `@/design-system/components/segmented-control`
- Switch: turns a setting on or off right away. Use Checkbox for picking items or a choice saved with a form. `@/design-system/components/switch`
- Checkbox: picks items in a list, or a yes or no in a form; `checked="indeterminate"` for a partial selection. Use Switch for a setting that applies at once. `@/design-system/components/checkbox`

### Display

- Card: a white surface on the canvas. `variant` card (16px corners, content blocks), panel (8px, the app surface beside the sidebar) or raised (8px with a deeper shadow, a block on the panel itself like a comment); `padding` none, md, lg. `@/design-system/components/card`
- Collapsible: a section that shows and hides its content, like a group in a list. Parts: `Collapsible`, `CollapsibleTrigger` (draws its own chevron, marked `data-slot="collapsible-chevron"`), `CollapsiblePanel` (animates its height and clips overflow, so focus rings inside it draw inset with `focus-visible:-outline-offset-2`). `@/design-system/components/collapsible`
- Separator: a hairline between groups; `orientation="vertical"` in a row. `@/design-system/components/separator`
- Badge: a short label for status, priority or a tag. `tone` neutral, accent, danger, warning, success. Not clickable: use Button for that. `@/design-system/components/badge`
- Avatar: a person's picture, or their initials when there's none. `size` sm, md. `@/design-system/components/avatar`
- Markdown: Markdown shown read-only, styled like RichTextEditor's content, built as React elements so nothing runs as HTML; a newline is a line break. `highlight` sets texts off in the accent color, like the people a comment mentions. Use RichTextEditor to edit formatted text. `@/design-system/components/markdown`
- Kbd: one key of a keyboard shortcut. Take the keys from `useShortcutHint`, never a hard-coded ⌘, so Windows shows Ctrl. `@/design-system/components/kbd`

### Foundations

- provider: `DesignSystemProvider` wraps the app once. It applies the color scheme and renders toasts. `@/design-system/provider`
- color-scheme: the light, dark or system choice. `useColorScheme()` reads it, `colorScheme.set()` changes it. `@/design-system/color-scheme`
- shortcuts: `useShortcut("c", fn)` for one key, `useKeySequences({ "g i": fn })` for two-key sequences, `useShortcutHint` for the platform's key label. `@/design-system/shortcuts`
- styles: class strings that popups, popup items and field triggers share. Use them only inside primitives. `@/design-system/styles`
- time-ago: `timeAgo(iso)` says how long ago a time was: "just now", "2m ago", "yesterday". `@/design-system/time-ago`
- markdown: `parseMarkdown(text)` reads Markdown into Tiptap JSON with no editor, the way RichTextEditor and Markdown do; `markdownText(text)` is its words on one line, for previews. `@/design-system/markdown`
- cn: joins class names with tailwind-merge, so the last class for a property wins. `@/design-system/cn`
- tiptap-adapter: `tiptapAdapter(editor)` connects a Tiptap editor to ui-sdk's TriggerMenu. Only RichTextEditor uses it. `@/design-system/tiptap-adapter`
- placed: the `Placed<T>` props type every primitive uses, with `className` as a plain string. `@/design-system/placed`

## Checking your work

- After a visual change, open the page on the dev server and look at it at 390 and 1280 wide, in light and dark.
- Run `pnpm` only from the project root (or with `-C <root>`). Run inside a package in `node_modules`, it installs that package's own dependencies there, including a second React, and the app goes blank with "Invalid hook call".
- After `pnpm add` or `pnpm remove`, restart the dev server. When a change doesn't show up or the page goes blank, read the console for "Outdated Optimize Dep" or a failed reload before debugging the code.
- Timing and animation checks need the Browser pane displayed (`tabs_context` says so): a hidden pane throttles frames and fakes snapping animations. ui-sdk ends popup and panel animations on its own timers, so sample frames at full speed instead of slowing `playbackRate`.
- Report what you saw running and what you didn't as two separate things. Anything you didn't look at is "unverified".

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
- Oracle files: `worker/*.oracle.test.ts`. Gap check: `pnpm exec oracle-gaps --package . --source worker/issue-input.ts --tsconfig tsconfig.worker.json`.

<!-- END @tanstack/oracles -->
