# Roadmap

Features we've agreed to build. Tick one off when its work is merged into `main`, and note where it's being built while in progress.

- [x] **Projects**: separate issue tracking per project, with keys counted per project (WEB-3). Projects can be renamed, rekeyed (old issue and project links keep working), archived and unarchived, and deleted while empty, from the project page's menu, its sidebar row's right-click menu or ⌘K; a move between projects shows in the activity. Left out: per-project labels, members, icons and colors.
- [x] **Board view**: issues in columns by status, dragged between them to change it. Left out: ordering cards by hand within a column, dragging on touch screens (the long-press menu moves them), and the Blocked badge on cards.
- [x] **Search issues in ⌘K**: type part of a title or a key (`WEB-3`, `web3`, `3`) and jump to the issue, from every project; up to 8, done and canceled below open ones. Words from a description find an issue too, after the title matches, and documents by title or text (up to 5); a result found in its text shows the words around the match. Left out: searching comments, and matching words that aren't next to each other.
- [x] **Due dates**: a date on an issue, an overdue filter, and an Inbox entry when one is due. Display → Ordering → Due date lists the soonest first and those with none last, and the selection bar sets the date on every selected issue. Left out: custom dates from the right-click menu and the selection bar.
- [x] **Account page**: change your own name, password and avatar in the app, not only with `pnpm add-user`. A picture is uploaded (it used to be a URL). Left out: cropping the picture, and signing out other devices after a password change.
- [x] **Settings and preferences, as in Linear**: the workspace's settings full screen with their own sidebar (Members, Labels, Agents, Design system), your own in a Preferences dialog (Profile, Security, Appearance). Members lists people and agents and deletes accounts; Labels is a table with project and issue counts. Left out: inviting people from the app (still `pnpm add-user`), roles, last seen, a label's last applied date, and an activity entry when deleting an account unassigns its issues.
- [x] **Filter menu by field**: one item per field (Status, Priority, Assignee, Labels, Project, Due date), each opening a submenu of its values with how many issues each would show, plus a search at the top that `F` opens. Active filters show as a count on the Filter button and on each field, and as chips under the header, one per field, each switching between "is" and "is not", opening its values, or removing itself. Left out: "is not" in the Filter menu itself (the chip switches it), and due date values beyond Overdue and Due today.
- [x] **More display options**: sub-grouping (status inside assignee, say), completed issues as all, past week or none instead of a switch, show or hide sub-issues and empty groups, and project and created as display properties. "Past week" reads when the issue was finished (`issues.completed_at`). Left out: grouping by project.
- [x] **Drag issues in the list**: drop a row in another group to change that field (status, priority or assignee), and hold Alt over an issue to drop it in as a sub-issue. A hint says what the drop will do. No hand ordering while the list is ordered by priority or a date. Reuses the board's pointer-event dragging and its menu fallback, whose new Parent issue… item sets a parent. Left out: dropping into a group the list hides because it's empty, scrolling the list while the pointer rests near its edge (the wheel scrolls mid-drag), and dragging on touch screens.
- [x] **GitHub link**: a PR that mentions `TCK-12` shows on the issue, and merging it moves the issue to Done. Set up in `docs/data.md`. Left out: commits and branches without a PR, a PR's checks and reviews, linking from Tack's side, and an activity entry when a PR is opened (only the merge is recorded).
- [x] **Images in issues and comments**: paste or drop a picture, stored in R2. Large ones shrink in the browser first (2560px, JPEG for photos), a click or Enter opens one full size, and a daily sweep deletes images no text has used for two days. Left out: uploads from before the `uploads` table (only local dev has any), images in a document's or comment's edit history (there is none), and the HEIC a phone may paste when it's small enough to skip shrinking.
- [x] **Manual ordering**: Display → Ordering → Manual, where issues keep the order they're dragged into, in the list and on the board, in their own group or another, and the row and card menu's Move up and Move down do the same from the keyboard. Left out: a shared order per project or per view (it's one order for every list), and moving to a chosen spot in another group from the menu (Status moves it, then Move up and Move down place it).
- [x] **Agents over MCP**: an agent is a user with a token (`pnpm add-agent`), and `/api/mcp` lets it list, read, create and change issues, comment, relate issues, read its Inbox and read and write documents, by key and name, through the app's own routes. Ported from OpenTodo's MCP server. Settings → Agents adds agents and gives or revokes their tokens, showing the `claude mcp add` command once. Left out: OAuth for claude.ai's connectors, marking agents as agents in the app, and anything that wakes an agent when it's assigned or mentioned.

## Dropped

- **Saved views**: named filters, grouping and ordering. Dropped while Tack has one user: the filters and layout already stay saved in the browser.

## Follow-ups

Unfinished work found along the way, written here when it comes up and struck off when it lands.

- **First deploy**: Tack has never been deployed. Set the `SESSION_SECRET` and `GITHUB_WEBHOOK_SECRET` secrets, `pnpm run deploy` (it checks and migrates first), `pnpm add-user --remote`, then add the webhook on GitHub (setup in `docs/data.md`). The Cloudflare database is migrated through 0022 and empty. Once the URL exists, end `deploy` with a `curl -fsS <url>/api/health` so a broken deploy shows at once.

- **Flaky rate-limit test**: `POST /api/account/password needs the current password, and five tries a minute` in `worker/api-auth.test.ts` failed once (403 where it expected 429) and passed on three reruns. `LOGIN_LIMIT` is Cloudflare's rate-limit binding, whose local window likely resets on a clock-minute boundary mid-test; the login test next to it has the same shape.

## Fragile spots

Working today, but the first place to look when something nearby breaks.

- **The filter menu's search box** (`src/components/issues/view-controls.tsx`): ui-sdk says a menu shouldn't hold a text field, so the menu catches keys before ui-sdk sees them and sends letters typed on an item into the search. A ui-sdk update that changes menu key handling can break typing or arrow keys there. The `design-system` skill describes the approach.
