# App

What each page and composite does, and where it lives.
Storage, routes and keys are in `docs/data/` (index: `docs/data.md`); how UI is built is in the `design-system` skill.

## Shell and pages

- An issue's page is `/issues/:key` (`/issues/web-3`), a project's list `/projects/:key`, and `/issues` lists every project's issues.
  Keys are lowercase in URLs, and an address with capitals opens the same page and turns lowercase (`src/routes/_app/-key-params.ts`).
- The sidebar (`src/components/shell/app-sidebar.tsx`) holds the command palette's Search button, which the settings sidebar holds too, and the Projects section.
  Its top row is you, by picture and name, opening a menu of Settings and Sign out, and New issue, the one button for it (a phone has it in the list pages' header).
  Below `md` it hides, and a menu button in each page's header (`PageHeader`, through `OpenNavContext`) opens it in a dialog.
- The pages the sidebar and the settings sidebar list are one table, `src/components/shell/destinations.tsx`, which ⌘K's "Go to …" and the `G`-then-key shortcuts read too.
- Each page names its browser tab through `PageHeader`'s `pageTitle`.
- An address no page has shows "Page not found" inside the shell (`src/routes/_app/$.tsx`).
- After every page change the shell moves keyboard focus to the new page's title, its one `h1`, unless the page kept or placed focus itself, as the Inbox does on its rows; then it announces the page's name instead (`page-focus.ts` in the design system).
  A new document opens with its title selected, and the first Tab on any page is "Skip to content".
- ⌘K (`src/routes/_app/-commands.tsx`, over `app-palette.tsx`) lists what it can do to the issue at hand first, then every other action, and searches issues by key, title, description and comment (`searchIssues` in `src/components/issues/search-issues.ts`) and documents by title and text (`searchDocuments` in `src/components/documents/search-documents.ts`).
  The issue at hand (`issuesAtHand` in `issue-keys.ts`) is the selection, else the row with focus or under the pointer, whichever was used last, else the issue on screen; the palette's top line names it.
  `issue-commands.tsx` holds what it does to them, each field a step of its own; typing on the first page finds a step's values too ("done", a label's name).
  Every key for an issue is in `issueKeys` (`issue-keys.ts`), as in Linear: S, P, A, L, Shift+D and Shift+P open the palette on their step, I takes the issue, and Ctrl+. and its kin copy.
  The palette, the right-click menu and the list of shortcuts (`?`, `shortcuts-dialog.tsx`) read that table; a key bound anywhere else gets its row in `shortcutGroups` in `-commands.tsx`.
  Settings → Preferences turns the keys without Ctrl or ⌘ off (WCAG 2.1.4; `useCharacterKeys` in `shortcuts.ts`).
  What Linear and others do, and which keys browsers keep: `docs/research/command-menu-and-hotkeys.md`.
  Comments stay on the server: the palette hands its text to `searchComments` (`src/data/comment-search.ts`), which fetches matches for `searchIssues` to rank after descriptions.
- New issues: call `useNewIssue()(defaults)` from anywhere in the shell to open the dialog prefilled, as the group "+" buttons do.
  It goes in the project of the page it's opened from (a project's list or one of its issues), else the first project, and made on My issues it's assigned to you.
  Closed by Escape, a click outside, a reload or a session that ends, it keeps what was typed and offers it back (Restore draft) the next time it opens, until the tab closes or you sign out; Cancel drops it.

## Issues (`src/components/issues`)

- The list (`issue-list.tsx`): `J`, `K` and the arrows move the focus through the rows, which are selected with their checkbox or `X`, a range with Shift (a click or an arrow) and all with Ctrl+A, after which the selection bar, the right-click menu and ⌘K change all of them.
  A row dragged with a mouse, pen or held finger (a long press opens its menu, and moving on drags) onto another group changes the field it groups by, or, with Alt held, onto another issue becomes its sub-issue; a hint by the pointer says what the drop does (`list-drag.tsx`).
  A sub-issue whose parent is in the same group sits under it, indented with a tree line, and a parent row has an outlined chip of its finished and total sub-issues that lists them on hover, as in Linear (`threaded.ts`, `sub-issue-chip.tsx`); the list's ordering, Manual ordering's places and Move up and Move down still treat every row as a row of the group.
  Indentation stops at three levels, one in a narrow list.
  It draws only the rows near the screen, the nearest one of each group further off, and any focused, dragged or with a menu open (`virtual-items.tsx`, on TanStack Virtual), so the browser's own Ctrl+F finds only those: ⌘K searches every issue.
  Every row is one line and one height, which `ROW` in `issue-list.tsx` must match.
  A row shows two labels and "+N", and drops its other parts by the list's own width, so the title always keeps some room (`issue-row.tsx`).
  Keyboard focus follows an issue that a change moves to another group or column, or goes to its neighbor when it leaves the list (`keep-focus.ts`).
  Under Priority (the default) and Due date ordering, finished issues come after open ones, last finished first, as neither says anything about finished work (`ordered` in `list-view.ts`).
  Display → Completed starts at Past week, and a line at the end of the list, board or calendar counts the older finished issues it hides, with Show all.
  In Display → Ordering → Manual a drop also lands in the gap the pointer is nearest, and the row and card menu gets Move up and Move down (the places, `issues.sort_order`, come from `manual-order.ts`).
- The filters (`view-controls.tsx`): the Filter menu picks values per field, and `FilterBar` shows the ones that are on as chips under the header of All issues, My issues and a project, each switching its field between "is" and "is not" (`excluded` in the view), changing its values or removing itself.
  Each of those pages keeps its own filters (`ListPageContext` in `src/data/view.ts`); the layout, grouping and the rest of the view are shared.
  `visible` in `list-view.ts` applies them.
  A filter on a label someone else renames follows it to its new name, and goes when the label is deleted (`followLabels` in `src/data/issues.ts`).
- Upcoming deadlines (`upcoming-list.tsx`), above the list or board on My issues, not its calendar: your open issues due Today, Tomorrow and This week, each group with its count, side by side and stacked on a phone.
  The week ends on Sunday (`upcoming.ts`), empty groups are left out, the page's filters don't narrow it, and with nothing due it isn't there.
- The board (`issue-board.tsx`), the List/Board/Calendar switch's second layout: a column per status, cards dragged between them or moved from their right-click or long-press menu.
  A column draws only the cards near the screen, as the list does, measuring each as it's drawn.
- The calendar (`issue-calendar.tsx`), its third layout: a month of due dates in weeks from Monday (`calendar.ts` has the month logic), where dragging an issue to another day makes it due then and a day's "+" opens the new-issue dialog with that date.
  A day shows three issues, then "+N more"; that and the day's number open its whole list, with a date field per issue, the way to any day without dragging (the issue's menu has the near ones).
  The page's filters and ordering apply, grouping and display properties don't, and the header counts the issues left out for having no due date.
  The month last shown is kept until the page reloads.
- A row and its right-click menu; its Move to project… and Parent issue… items open ⌘K on that step, as the selection bar's … opens it for the selection, and its Copy submenu copies the ID, title, link or git branch name (`copy.ts`).
  A done or canceled issue's title is struck through.
  Setting an issue on screen done, by anyone, pops its status icon, draws the line through its title and washes its row in the success color for a moment (`just-done.ts` says when, `issue-done.css` how); reduced motion keeps only the wash's fade.
  A board card does the same, less the icon, which it doesn't show.
- The stepper to the issue above or below, with `J` and `K`.
- Status, priority, assignee, label and project names and icons come from `options.tsx`, for the pickers, the filters and the list's groups.
- Status and priority icons, labels with a colored dot, properties, sub-issues under the description, and in the sidebar relations (the parent issue first, set from Add relation) and the GitHub pull requests and commits that mention the issue, a pull request that only mentions it marked Mentions (`pull-requests.tsx`).
  Under an open one, its checks as one Checks row, as in Linear: the worst state's icon, linking to the PR's checks on GitHub, and a short bar at its end, a segment per check in its color, whose tooltip counts each state; hovering the row opens a card with each check's row: icon, name, duration (counting up while it runs) and a link to its run on GitHub, failing first (`check-states.ts` holds the icons, the duration and its clock).
- The blocked-by and blocking chips on rows and board cards (`blocking-chips.tsx`): an icon and a count.
- "Waiting on" (TCK-36, `waiting-on.tsx`): an issue with an open blocking question shows a chip on its row and board card (the question icon and the first names of everyone asked; its hover card lists the questions and it opens the oldest), and a line under its title on the issue page and under each open pull request ("Waiting on Ada" and the question's first line, jumping to it in the feed).
- `IssueLink`: one issue as a status, key and title link, for short lists of issues.
- The activity feed with comments (its sentences and icons in `describe-event.tsx`, shared with the Inbox list), the Inbox list, the title edited in place, and the new-issue dialog.
- A question's card in the feed (`docs/data/questions.md`): "Question for <name>", a Blocking badge while it blocks, and its options as lettered rows with their reasons, the asker's pick marked (`question-options.tsx` on `ChoiceList`).
  For the person asked one click on a row answers, and a last row, "Write your own…", turns the thread's reply box into an answer with an Answer button; everyone else reads the options as text.
  Once answered, the chosen row shows a check and "Answered by <name>", or "<name> answered in chat (relayed by <agent>)" for an answer the asker recorded with `record_answer`, and the others fade; the comment's menu withdraws an open one, for the asker or the person asked.
- `PageHeader` and `EditableText` live here, but document pages use them too.
- The Inbox (`src/routes/_app/inbox.tsx`) is laid out like a mail app (TCK-325): a list of one row per issue that keeps its width, and beside it the issue a row opened, at `/inbox/$key` (below 1024 px wide, in the list's place).
  J and K step through the list, taking focus to the row they open, and the X or Escape closes the issue.
  `-inbox-rows.ts` decides what the list holds, for the list and for J and K.
  A row (`inbox-row.tsx`) reads like an email: who and when, the issue's title, then two lines of what they said or did; opening it goes to the comment it shows.
  Tabs, search, snooze and groups by date were left out on purpose: the list is short.
  The issue page itself is `-issue-page.tsx`, shared by `/issues/$key` and `/inbox/$key`; it puts the properties beside the text or under it by its own width, not the window's.
  Each row archives its issue, or in Archived moves it back, with its button or E (on the row with focus, else the one under the pointer, else the open one); archiving the open one opens the next.
  Archiving from the keyboard moves focus to the next row.
  The header's one menu marks all as read, archives every row at once, with Undo in its toast, which brings the unread ones back unread, and switches to Archived and back.
  Above the rows, "Needs your answer" pins the open questions asked of you, in the same row; opening one shows the issue at the question, the only place to answer it, and E leaves it alone.
  Once answered it leaves the list while its issue stays open, and J goes on to the row that followed it.

## Documents (`src/components/documents`)

- Markdown pages anyone can write, at `/documents` and `/documents/:id` (`G` then `D`).
  The `documents` table, `GET`/`POST /api/documents` and `GET`/`PATCH`/`DELETE /api/documents/:id` (the `GET` is the MCP server's `get_document`), validated by `worker/document-input.ts`; the author is the signed-in user.
  `src/data/documents.ts` is their store, built like the issues one.
- A new document starts as "Untitled".
- Documents and issue descriptions are edited in `RichTextEditor`, which stores only what a person changed: a passage nobody touched keeps its own Markdown, and what the editor has no block for (HTML tags, footnotes) shows as text.
  Someone else's change shows at once and merges line by line with what you're typing; when both changed the same lines, a note under the text asks which to keep.
  Text that couldn't be stored stays on screen with "Try again", and in the tab's sessionStorage through a reload (`src/design-system/text-sync.ts`).
- Each has an icon and color picked from `document-icons.ts` (the name is stored; an unknown name shows the plain page), and the Worker records who saved it last (`last_edited_by`), shown in the "Updated 2m ago" popover under the title.
- The document list (`document-list.tsx`): each row shows who saved the document last and when.
  The page's view (TCK-145, `document-view.ts`, kept in memory until a reload) is in the header: a Filter menu (Last edited by; Issues: linked to an issue or not, read from the issues' `documents`) and a Display popover with Ordering (Last updated, Created, which shows the created date, or Title), both built like the issue list's (`document-controls.tsx`); ⌘K searches the documents.
  Filters are OR within a field and AND across them, and the count beside a value is among what the other field lets through.
- The linked-documents block on an issue page.

## Settings

Full screen at `/settings` (`G` then `S`, or the sidebar's top menu): on those pages `_app.tsx` swaps the app sidebar for `SettingsNav` (`src/components/shell/settings-nav.tsx`), whose "Back to app" returns to the last page outside settings, its view included.
Your own settings and the workspace's, each a page, as in Linear:

- **You**: Profile (`/settings/profile`, which `/settings` opens: your name and picture, and linking your GitHub account, so pull requests you open show as yours), Security (password, signing out other devices) and Preferences (theme, whether project progress shows and, only when Tack can send email, a switch for each email: a question asked of you, a mention, an issue assigned to you; Email in `docs/data/inbox.md`).
  GitHub's sign-in returns to `/settings/profile`, and `?preferences=` on any address, which older emails link to, opens Preferences.
- **Workspace**: Members, Labels, Agents, GitHub (the app, where it is installed, the switch that moves issues with their pull requests, and Bring in past pull requests for a repository; `docs/data/github.md`), Export and import (`/settings/export`: the whole Tack to one file, and that file into an empty Tack, plus Linear's CSV export or a GitHub repository's issues into a project picked here; `GET /api/export` in `docs/data/routes.md`); Developer: the design system (`/settings/design-system`).
  Each page keeps its own `PageHeader`.
  `-settings-parts.tsx` holds what they share: `Row`, `Section` and `useSubmit` for forms, `SettingsTable` (a filter, then a table with `tableRow` and `tableCell`) for the list pages, and `ShownOnce` for a token, secret or link a dialog shows only once.
  The Worker's messages name the API's fields ("body must be at most 10000 characters"), so `src/data/plain-words.ts` words them for a person: a toast or form error about something someone typed goes through `plainWords`, as every change `src/data/issues.ts` sends and every `useSubmit` form already do.

Settings → Members (`/settings/members`) lists the people, from `GET /api/members`, and who is invited, with their open assigned issues; each row's menu deletes the account (`-delete-member.tsx`, also on Agents).

## Labels

Shared by every project, created from an issue's Labels picker or Settings → Labels (`/settings/labels`, or ⌘K), a table with how many projects and issues use each, whose row menu renames, recolors and deletes them (`LabelMenu` in `label-list.tsx` in issues).

## Projects (`src/components/shell`)

- The sidebar lists them with their open counts, and its "+" opens the new-project dialog (`project-dialog.tsx`, which also edits one).
- A project's progress is a thin bar and the percentage of its issues done, under its sidebar row and at the top of its page, which adds "3 of 12 done" (`project-meter.tsx`).
  Canceled issues count in neither number (`leftOut` in `progress.ts`), and a project with no issues that count shows no bar.
  The Project progress switch in Settings → Preferences hides every bar; it's saved in this browser, on until turned off (`src/data/progress-setting.ts`).
- Moving an issue from its Project picker gives it the next number there.
- The project page's "…" menu, its sidebar row's right-click menu and ⌘K (on its page or one of its issues) edit its name and key, archive or unarchive it, and delete it while it has no issues (`project-actions.tsx`).
- Reviews (`/reviews`, `G` then `R`, in the sidebar) lists pull requests from every repository Tack's GitHub App sees, as in Linear: Created (yours, once your GitHub account is linked) or All (`?all`), grouped Ready to merge (approved, checks passing, not a draft, and no issue it names waiting on a blocking question), Open, then Merged and Closed folded (`pull-request-list.tsx` in issues).
  Tack's merge gate is only this: a held pull request sits in Open with a "Waiting on Ada" chip, and nothing is sent to GitHub.
- An archived project leaves the sidebar, All issues and the new-issue choices; its page, links and ⌘K search keep its issues.

## Accounts and sign-in

- Accounts are the `users` table, with no open sign-up.
  A user with no `password_hash` (the seeded Grace and Alan) can be assigned issues but can't sign in until they take the account with an invite.
  Everyone shares one workspace and sees every issue.
  `issues.assignee_id` holds a user id, and the Worker rejects ids that aren't users.
  `usePeople()` lists every user for assignees.
- Your settings pages change your own name, password and theme, upload or remove your picture (saved at once), and sign out your other devices; `src/data/account.ts` saves them.
- **Onboarding.** While nobody can sign in (a fresh deploy), `/login` shows "Set up Tack" instead and makes the first account (`POST /api/setup`), signed in at once.
  Whoever opens a fresh deploy first gets it, so open it right after deploying.
  After that, Settings → Members' Invite makes a link for one email (`/join/<token>`, good for 7 days, shown once), which the person opens to pick a name and password and is signed in.
  When Tack can send email (`worker/email.ts`: `EMAIL_FROM` set, plus SMTP when self-hosted; `GET /api/email` says), Invite emails the link instead and the page says "Send invite"; with none, or when the email fails, the dialog shows the link for the inviter to pass on, and the page shows no email wording.
  The same email again makes a new link and the old one stops working; a pending invite's row makes a new link (resends it, with email) or revokes it, and a person who can't sign in yet gets "Make invite link" ("Send invite") on their row, which takes over that account (its issues stay theirs).
  The signed-out pages share `src/routes/-auth-card.tsx`.
- **Admins** (`users.is_admin`, migration 0041; `getMe().admin`, from `GET /api/session`).
  The first account is one, and every person who could sign in before 0041 became one; an agent never is.
  Only admins invite, manage members (the role, reset links, deleting) and agents, and change the GitHub link; anyone else sees Members without Invite or row menus, and Agents and GitHub as "Only admins …" (`forAdmins` in `-settings-parts.tsx`).
  A member's row menu has Make admin / Remove admin role; the last admin who can sign in can't lose it ("Make someone else who can sign in an admin first").
- **Reset links.** A forgotten password: an admin picks Make reset link on that person's row, and the dialog shows `/reset/<code>` once, good for a day, to send on (`src/routes/reset.$code.tsx`).
  The person picks a new password there and is signed in, and signed out everywhere else; the link then stops working.
  `pnpm add-user` still sets a password from a terminal, and `--admin` makes an admin when none can sign in.
- Settings → Members deletes an account (`DELETE /api/members/:id`, admins only, never your own): it's signed out at once, its issues go unassigned and its Inbox and reactions go too.
  Its comments, activity and documents stay and show as by "Someone", which is how the app already names an id that isn't in the people list.
- `worker/auth.ts` checks the password (PBKDF2) and sets a signed, HttpOnly session cookie holding the user id and their session version (`users.session_version`), valid for 30 days.
  The Worker looks the user up on every request and refuses a cookie at an old version, so deleting a user signs them out, and changing the password (in Settings → Security or with `pnpm add-user`) or "Sign out other devices" signs out every cookie but the new one that browser gets.
  Changing the `SESSION_SECRET` secret signs everyone out.
- Opening a page signed out, or a session ending there, goes to `/login?to=<page>`, and signing in goes back to it (`afterSignIn` in `src/data/session.ts`, pages of this app only); `ended` makes the login page say the session ended.
  Only a 401 means signed out: when the server can't be reached the page says that instead (`SessionError` in `src/routes/-auth-card.tsx`).
- Agents are users too, with a token instead of a password (`docs/data/agents.md`), added, given or stripped of tokens and deleted in Settings → Agents (`/settings/agents`) or added with `pnpm add-agent`.
  A new token shows once, in the `claude mcp add` command.
  An agent's menu there sets its webhook (`-agent-webhook-dialog.tsx`; Agent webhooks in `docs/data/agents.md`), whose signing secret also shows once, and changes or removes its picture.
  An agent looks like a person, with its own picture or its name's gradient, and can set its own picture with the MCP tool `set_my_picture` (in the `admin` toolset).
  An agent signs in to the app in a browser with a one-time link made from its token (`pnpm tack signin-link`; In a browser, in `docs/data/agents.md`), for a day.
  What marks one is `agent` on each of `usePeople()`: the assignee picker and the @ list say "Agent" after the name, `Avatar` adds "(agent)" for screen readers, and Settings → Agents lists them, not Members.
- Every `/api` route except `/api/health` and `/api/login` needs that cookie, and `/api/login` allows 5 tries a minute per IP.
- In the app, `src/data/session.ts` holds the signed-in user (`getMe()`), `_app.tsx` sends anyone signed out to `/login`, and any 401 from the API does the same.
