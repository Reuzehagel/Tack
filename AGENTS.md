# Tack

A simple issue tracker. Vite + React 19 + TypeScript SPA with TanStack Router, served by a Cloudflare Worker (`worker/index.ts`, configured in `cloudflare.config.ts`). Use the `cf` CLI, not Wrangler. Package manager: pnpm.

- `pnpm dev`: dev server with the Worker (`cf dev`), on a local copy of the D1 database
- `pnpm db:migrate` / `pnpm db:seed`: apply `migrations/` (schema) or `db/seed/` (sample projects, issues and documents, dev only) to the local database. A new schema change is a new numbered file in `migrations/`, never an edit to an applied one.
- `pnpm db:sql "<SQL>" [--remote]`: runs one statement on the local database (or Cloudflare's) and prints its rows.
- `pnpm check`: typecheck, lint (warnings fail it) and tests (Vitest, `src/**/*.test.ts(x)` and `worker/**/*.test.ts`). `pnpm oracles`: the oracle gap check. The pre-commit hook runs both and refuses changes to committed migrations, and a Claude hook lints every file you edit.
- `pnpm dev-login`: after `db:seed`, gives sample user Ada a generated password and writes `.dev.vars` (that password on its first line, plus `SESSION_SECRET`); restart the dev server after. `pnpm dev` then signs you in as Ada with no login page (`DEV_AUTO_SIGN_IN` in `cloudflare.config.ts`, development mode and localhost only); set it to `''` to test signing in.
- `pnpm add-user [--remote]`: prompts for email, name and password and adds the account to the local (or Cloudflare) database. The same email again sets a new name and password.
- `pnpm build` / `pnpm deploy`

## App

- Routes: `src/routes/_app.tsx` is the shell (sidebar, new-issue dialog, `C` and `G`-then-key shortcuts, and the `<main>` landmark). An issue's page is `/issues/:key` (`/issues/web-3`), a project's list `/projects/:key`; keys are lowercase in URLs and either case opens the page (`keyParams` in `src/routes/_app/-key-params.ts`), and `/issues` lists every project's issues. Below `md` the sidebar hides and a menu button opens it in a dialog. Each page names its browser tab through `PageHeader`'s `pageTitle`. Pages inside it live in `src/routes/_app/`. `/design-system` sits outside the shell.
- Composites by surface: `src/components/issues` (list, where rows are selected with their checkbox or `X` and a range with Shift, after which the selection bar and the right-click menu change all of them; the board (`issue-board.tsx`), the List/Board switch's other layout: a column per status, cards dragged between them with a mouse or pen, or moved from their right-click or long-press menu; row with its right-click menu, the stepper to the issue above or below with `J` and `K`, status and priority icons, labels with a colored dot, properties, sub-issues under the description, relations in the sidebar, `IssueLink` (one issue as a status, key and title link) for short lists of issues, `searchIssues` (the ⌘K issue results, which `_app.tsx` hands the sidebar's palette), the activity feed with comments (its sentences in `describe-event.tsx`, shared with the Inbox list), the Inbox list, the title edited in place, new-issue dialog), `src/components/documents` (the document list, and the linked-documents block on an issue page, which `linked-issues` in issues mirrors on a document page) and `src/components/shell` (sidebar with the command palette and the Projects section, and the new-project dialog). `PageHeader` and `EditableText` live with issues but document pages use them too. Routes compose across surfaces; composites don't import another surface.
- Data: D1 (binding `DB`) behind `worker/index.ts`, with client stores in `src/data/`. Read `docs/data.md` before changing a route, a table, a store, the activity feed or the Inbox: it lists the routes, what the activity records, how the Inbox triggers fill `notifications`, and how to rebuild a table to change a CHECK.
- Accounts: the `users` table, with no sign-up; `pnpm add-user` creates them. A user with no `password_hash` (the seeded Grace and Alan) can be assigned issues but can't sign in. Everyone shares one workspace and sees every issue. `issues.assignee_id` holds a user id, and the Worker rejects ids that aren't users. The account page (`/account`, from the sidebar or ⌘K) changes your own name, picture (an https URL in `users.avatar_url`, no upload) and password; `src/data/account.ts` saves them. Show someone's picture with `Avatar`'s `src` from `usePeople()`, or `PersonAvatar` in issues when you only hold their id.
- Sign-in: `worker/auth.ts` checks the password (PBKDF2) and sets a signed, HttpOnly session cookie holding the user id, valid for 30 days. The Worker looks the user up on every request, so deleting a user signs them out. Changing the `SESSION_SECRET` secret signs everyone out. Every `/api` route except `/api/health` and `/api/login` needs that cookie, and `/api/login` allows 5 tries a minute per IP. In the app, `src/data/session.ts` holds the signed-in user (`getMe()`), `_app.tsx` sends anyone signed out to `/login`, and any 401 from the API does the same. `usePeople()` lists every user for assignees.
- Documents: Markdown pages anyone can write, at `/documents` and `/documents/:id` (`G` then `O`). The `documents` table, `GET`/`POST /api/documents` and `PATCH`/`DELETE /api/documents/:id`, validated by `worker/document-input.ts`; the author is the signed-in user. `src/data/documents.ts` is their store, built like the issues one. A new document starts as "Untitled". Each has an icon and color picked from `src/components/documents/document-icons.ts` (the name is stored; an unknown name shows the plain page), and the Worker records who saved it last (`last_edited_by`), shown in the "Updated 2m ago" popover under the title.
- Projects: separate lists of issues, each with a name and a 2 to 5 character key that starts its issues' keys (WEB-1). The sidebar lists them with their open counts, and its "+" creates one (`POST /api/projects`). An issue's key counts in its project; moving it from the issue's Project picker gives it the next number there, and its old key still opens it. Labels, documents and relations are shared. `src/data/issues.ts` holds them (`useProjects`, `createProject`); `docs/data.md` explains the keys.
- New issues: call `useNewIssue()(defaults)` from anywhere in the shell to open the dialog prefilled, as the group "+" buttons do. It goes in the project of the page it's opened from (a project's list or one of its issues), else the first project.
- Images: pasted or dropped into a description, document, comment or the new-issue dialog, stored in R2 (binding `UPLOADS`; `cf dev` keeps a local bucket under `.cloudflare/state`) by `POST /api/uploads`, and kept in the text as `![name](/api/uploads/<id>)`. `uploadImage(file)` in `src/data/uploads.ts` is what the fields get as their `uploadImage` prop. Only signed-in people can see them. Nothing deletes an image whose text was removed.

## Design system

Read the `design-system` skill before building any UI.
Primitives live in `src/design-system/components`. Composites live in `src/components/<surface>`. Pages live in `src/routes`.
Check the index below before building or choosing a component. Lint enforces the system's mechanical rules (imports, `className` placement, tokens, ui-sdk wrapping), and each message names the fix.

Icons are Heroicons 16px solid: `import { InboxIcon } from '@heroicons/react/16/solid'`. Pass them as children with `aria-hidden="true"`; the parent primitive sizes them.

### Actions

- Button: runs an action; `render={<Link />}` to navigate. `variant` primary, secondary, ghost, danger, tag (a label that opens a menu, reading like Badge, or a toggle like a reaction, accent while `aria-pressed`); `size` sm, md, lg (a page's own icon, like a document's). An `aria-label` with only an icon inside makes it a square icon button. `@/design-system/components/button`
- Menu: a list of actions from a trigger or a right-click. Parts: `Menu`, `MenuTrigger` or `MenuContextTrigger`, `MenuContent`, `MenuItem`, `MenuCheckboxItem` (a toggle that keeps the menu open with `closeOnSelect={false}`), `MenuRadioGroup` and `MenuRadioItem` (pick one value, checked at the end), `MenuSub`, `MenuSubTrigger`, `MenuSubContent` (a submenu), `MenuGroup`, `MenuGroupLabel`, `MenuSeparator`. Use Dialog for anything that needs typing or confirming, CommandPalette for app-wide search. `@/design-system/components/menu`
- CommandPalette: the ⌘K search over every action, in groups with icons and key hints. Props: `trigger`, `groups`, `onAction`, and `search` (the search text to groups the caller filters and ranks, listed after the actions, like issues by key or title); an item's `prefix` (muted, like a key) and `keywords` are searched too. Use Menu for actions on one thing. `@/design-system/components/command-palette`

### Overlays

- Dialog: a modal for focused work or a confirmation. Parts: `Dialog`, `DialogTrigger`, `DialogContent` (`size` sm, md, lg), `DialogTitle`, `DialogDescription`, `DialogClose`. Use Menu for a quick choice of actions. `@/design-system/components/dialog`
- Popover: a small non-modal panel anchored to a trigger, for details or a short form. Parts: `Popover`, `PopoverTrigger`, `PopoverContent`, `PopoverTitle`, `PopoverDescription`, `PopoverClose`. Use Tooltip for plain text, Menu for a list of actions. `@/design-system/components/popover`
- Tooltip: a short plain-text hint on hover or focus, with an optional shortcut. Parts: `Tooltip`, `TooltipTrigger`, `TooltipContent`, `TooltipShortcut`. Nothing interactive inside: use a Popover for that. `@/design-system/components/tooltip`
- HoverCard: a card that opens while the pointer rests on its trigger or keyboard focus stays on it, for a preview of what the trigger points to, like the issues blocking one. Parts: `HoverCard`, `HoverCardTrigger` (a link: `render={<Link />}`), `HoverCardContent`. Links inside are fine (the Blocked card links each blocker); for a form or buttons use a Popover, for one line of text a Tooltip. `@/design-system/components/hover-card`
- Toast: a brief message after an action, with an optional undo. Call `toast(title, { description, action })`; the provider renders them. `@/design-system/components/toast`

### Forms

- Input: one line of text. Use Textarea for more than one line. `@/design-system/components/input`
- Textarea: multi-line text that grows with its content. `variant` field (boxed, forms), plain (no box, inside a Card that frames it, like the comment box) or heading (a page title that reads as plain text, with no hover background or focus ring; the issues surface wraps it in `EditableText`, which saves on blur). `mentions` (people as `{ value, label }`) makes typing @ list them, and choosing one inserts "@" and the name. `uploadImage` (stores a file, resolves to its URL) makes a pasted or dropped image insert `![name](url)`, reading "Uploading name…" until it's stored; a failed upload is taken out with a toast. Use Input for one line in a form, RichTextEditor for formatted text. `@/design-system/components/textarea`
- Select: picks one option from a short fixed list. Props: `label`, `items` of `{ value, label, icon? }`, `value` or `defaultValue`, `onValueChange`; `variant` field (boxed, for forms) or ghost (plain text until hovered, for property lists). Use Combobox once the list needs search. `@/design-system/components/select`
- Combobox: picks one option from a long list, with search inside the popup, like an assignee picker. Same props as Select plus `emptyText`, a third `variant` icon (only the chosen icon, for editing inside a list row), and a `shortcut` key per option that picks it while the search is empty. `MultiCombobox` from the same file picks any number, like labels: `value` is a list, `children` is what the trigger shows, `variant` ghost or icon (a "+" named by `triggerLabel`), `shortcut` opens it with a key, `defaultOpen` opens it as it appears (after a menu item asked for it), `anchor` opens the list beside a steady element when the trigger moves, and `onCreate` adds a "Create …" row for text no option matches. Use Select for a short fixed list. `@/design-system/components/combobox`
- RichTextEditor: formatted text stored as Markdown, edited in place. Select text for a formatting toolbar (text style, lists, bold, italic, strikethrough, code, link), type `/` for blocks, or type Markdown shortcuts like `#` and `-`. Props: `label`, `value` (Markdown), `onCommit` (runs 3 seconds after typing stops, or on blur, when the text changed; resolve `true` to show "Saved"), `placeholder`, `uploadImage` (as Textarea's: the image shows at once, faded until stored, and nothing saves meanwhile). Use Textarea for plain text. `@/design-system/components/rich-text-editor`
- SegmentedControl: picks one of two to five views or modes, all visible at once. Parts: `SegmentedControl`, `SegmentedControlItem`. Use Select for more options. `@/design-system/components/segmented-control`
- Switch: turns a setting on or off right away. Use Checkbox for picking items or a choice saved with a form. `@/design-system/components/switch`
- Checkbox: picks items in a list, or a yes or no in a form; `checked="indeterminate"` for a partial selection. Use Switch for a setting that applies at once. `@/design-system/components/checkbox`

### Display

- Card: a white surface on the canvas. `variant` card (16px corners, content blocks), panel (8px, the app surface beside the sidebar) or raised (8px with a deeper shadow, a block on the panel itself like a comment); `padding` none, md, lg. `@/design-system/components/card`
- Collapsible: a section that shows and hides its content, like a group in a list. Parts: `Collapsible`, `CollapsibleTrigger` (draws its own chevron, marked `data-slot="collapsible-chevron"`), `CollapsiblePanel` (animates its height and clips overflow, so focus rings inside it draw inset with `focus-visible:-outline-offset-2`). `@/design-system/components/collapsible`
- Separator: a hairline between groups; `orientation="vertical"` in a row. `@/design-system/components/separator`
- Badge: a short label for status, priority or a tag. `tone` neutral, accent, danger, warning, success. Not clickable: use Button for that. `@/design-system/components/badge`
- Avatar: a person's picture (`src`, a URL or null), or their initials when there's none or it fails to load. `size` sm, md, lg (the account page). `@/design-system/components/avatar`
- Markdown: Markdown shown read-only, styled like RichTextEditor's content, built as React elements so nothing runs as HTML; a newline is a line break. `highlight` sets texts off in the accent color, like the people a comment mentions. Images show only when uploaded to Tack (`trustedImage`); another site's image is a link to it, as in RichTextEditor. Use RichTextEditor to edit formatted text. `@/design-system/components/markdown`
- Kbd: one key of a keyboard shortcut, hidden on touch screens (`pointer-coarse`). Take the keys from `useShortcutHint`, never a hard-coded ⌘, so Windows shows Ctrl. `@/design-system/components/kbd`

### Foundations

- provider: `DesignSystemProvider` wraps the app once. It applies the color scheme and renders toasts. `@/design-system/provider`
- color-scheme: the light, dark or system choice. `useColorScheme()` reads it, `colorScheme.set()` changes it. `@/design-system/color-scheme`
- shortcuts: `useShortcut("c", fn)` for one key, `useKeySequences({ "g i": fn })` for two-key sequences, `useShortcutHint` for the platform's key label. `@/design-system/shortcuts`
- styles: class strings that popups, popup items and field triggers share. Use them only inside primitives. `@/design-system/styles`
- day: days written YYYY-MM-DD with no time zone, like a due date. `today()` on this device's calendar, `fromToday(n)`, `dayLabel(day)` ("Dec 31", with the year when it isn't this one). `@/design-system/day`
- time-ago: `timeAgo(iso)` says how long ago a time was: "just now", "2m ago", "yesterday". `@/design-system/time-ago`
- markdown: `parseMarkdown(text)` reads Markdown into Tiptap JSON with no editor, the way RichTextEditor and Markdown do; `markdownText(text)` is its words on one line, for previews. `ImageNode` is the image both read and render, `trustedImage(src)` says whether it shows as a picture, `safeHref(href)` whether a link is one. `@/design-system/markdown`
- cn: joins class names with tailwind-merge, so the last class for a property wins. `@/design-system/cn`
- tiptap-adapter: `tiptapAdapter(editor)` connects a Tiptap editor to ui-sdk's TriggerMenu. Only RichTextEditor uses it. `@/design-system/tiptap-adapter`
- placed: the `Placed<T>` props type every primitive uses, with `className` as a plain string. `@/design-system/placed`

## Checking your work

- After a visual change, open the page on the dev server and look at it at 390 and 1280 wide, in light and dark. Resizing reloads the page: wait for the tab title before a screenshot.
- Run `pnpm` only from the project root (or with `-C <root>`). Run inside a package in `node_modules`, it installs that package's own dependencies there, including a second React, and the app goes blank with "Invalid hook call".
- After `pnpm add` or `pnpm remove`, restart the dev server. When a change doesn't show up or the page goes blank, read the console for "Outdated Optimize Dep" or a failed reload before debugging the code.
- Timing and animation checks need the Browser pane displayed (`tabs_context` says so): a hidden pane throttles frames and fakes snapping animations. ui-sdk ends popup and panel animations on its own timers, so sample frames at full speed instead of slowing `playbackRate`.
- Report what you saw running and what you didn't as two separate things. Anything you didn't look at is "unverified".

## Oracle tests

Before you change code that `pnpm oracles` checks (the `--source` lists in `package.json`: Worker parsers, the document icon and the issue store's updates) or an `*.oracle.test.ts(x)` file, read `docs/oracles.md` in full: those laws belong to Nick, and the work goes oracle first. The `@tanstack/oracles` setup block lives there too.
