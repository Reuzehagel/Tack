# Roadmap

Features we've agreed to build. Tick one off when its work is merged into `main`, and note where it's being built while in progress.

- [x] **Projects**: separate issue tracking per project, with keys counted per project (WEB-3). Left out of the first version: renaming, deleting or archiving projects, changing a key, per-project labels, members, icons and colors, and recording a move in the activity.
- [x] **Board view**: issues in columns by status, dragged between them to change it. Left out: ordering cards by hand within a column, dragging on touch screens (the long-press menu moves them), and the Blocked badge on cards.
- [x] **Search issues in ⌘K**: type part of a title or a key (`WEB-3`, `web3`, `3`) and jump to the issue, from every project; up to 8, done and canceled below open ones. Left out: searching documents and descriptions.
- [x] **Due dates**: a date on an issue, an overdue filter, and an Inbox entry when one is due. Left out: due dates in the selection bar, sorting by due date, and custom dates from the right-click menu.
- [x] **Account page**: change your own name, password and avatar in the app, not only with `pnpm add-user`. Left out: uploading a picture (it's a URL), and signing out other devices after a password change.
- [x] **Images in issues and comments**: paste or drop a picture, stored in R2. Follow-ups: delete images whose text was removed, resize large ones, open them full size.
- [ ] **GitHub link**: a PR that mentions `TCK-12` shows on the issue, and merging it moves the issue to Done.
- [x] **Filter menu by field**: one item per field (Status, Priority, Assignee, Labels, Project, Due date), each opening a submenu of its values with how many issues each would show, plus a search at the top that `F` opens. Active filters show as a count on the Filter button and on each field. Left out: "is not" filters, filter chips under the header, and due date values beyond Overdue and Due today.
- [x] **More display options**: sub-grouping (status inside assignee, say), completed issues as all, past week or none instead of a switch, show or hide sub-issues and empty groups, and project and created as display properties. Left out: a completion date ("past week" reads the issue's last update), and grouping by project.
- [x] **Drag issues in the list**: drop a row in another group to change that field (status, priority or assignee), and hold Alt over an issue to drop it in as a sub-issue. A hint says what the drop will do. No hand ordering while the list is ordered by priority or a date. Reuses the board's pointer-event dragging and its menu fallback, whose new Parent issue… item sets a parent. Left out: dropping into a group the list hides because it's empty, scrolling the list while the pointer rests near its edge (the wheel scrolls mid-drag), and dragging on touch screens.
- [x] **Manual ordering**: Display → Ordering → Manual, where issues keep the order they're dragged into, in the list and on the board, in their own group or another, and the row and card menu's Move up and Move down do the same from the keyboard. Left out: a shared order per project or per view (it's one order for every list), and moving to a chosen spot in another group from the menu (Status moves it, then Move up and Move down place it).

## Dropped

- **Saved views**: named filters, grouping and ordering. Dropped while Tack has one user: the filters and layout already stay saved in the browser.

## Fragile spots

Working today, but the first place to look when something nearby breaks.

- **The filter menu's search box** (`src/components/issues/view-controls.tsx`): ui-sdk says a menu shouldn't hold a text field, so the menu catches keys before ui-sdk sees them and sends letters typed on an item into the search. A ui-sdk update that changes menu key handling can break typing or arrow keys there. The `design-system` skill describes the approach.
