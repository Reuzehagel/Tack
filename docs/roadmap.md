# Roadmap

Features we've agreed to build. Tick one off when its work is merged into `main`, and note where it's being built while in progress.

- [x] **Projects**: separate issue tracking per project, with keys counted per project (WEB-3). Left out of the first version: renaming, deleting or archiving projects, changing a key, per-project labels, members, icons and colors, and recording a move in the activity.
- [x] **Board view**: issues in columns by status, dragged between them to change it. Left out: ordering cards by hand within a column, dragging on touch screens (the long-press menu moves them), and the Blocked badge on cards.
- [x] **Search issues in ⌘K**: type part of a title or a key (`WEB-3`, `web3`, `3`) and jump to the issue, from every project; up to 8, done and canceled below open ones. Left out: searching documents and descriptions.
- [x] **Due dates**: a date on an issue, an overdue filter, and an Inbox entry when one is due. Left out: due dates in the selection bar, sorting by due date, and custom dates from the right-click menu.
- [x] **Account page**: change your own name, password and avatar in the app, not only with `pnpm add-user`. Left out: uploading a picture (it's a URL), and signing out other devices after a password change.
- [x] **Images in issues and comments**: paste or drop a picture, stored in R2. Large ones shrink in the browser first (2560px, JPEG for photos), a click or Enter opens one full size, and a daily sweep deletes images no text has used for two days. Left out: uploads from before the `uploads` table (only local dev has any), images in a document's or comment's edit history (there is none), and the HEIC a phone may paste when it's small enough to skip shrinking. Being finished on `branch/image-care-dc735b`.
- [ ] **GitHub link**: a PR that mentions `TCK-12` shows on the issue, and merging it moves the issue to Done.
- [ ] **Filter menu by field**: one item per field (Status, Priority, Assignee, Labels, Project, and Due date once it lands), each opening a submenu of its values with how many issues have each, plus a search at the top that `F` opens. Today the menu is one flat list of priority, assignee and label checkboxes, with no status or project filter.
- [ ] **More display options**: sub-grouping (status inside assignee, say), completed issues as all, past week or none instead of a switch, show or hide sub-issues and empty groups, and more display properties (project, created, due date).
- [ ] **Drag issues in the list**: drop a row in another group to change that field (status, priority or assignee), and hold Alt over an issue to drop it in as a sub-issue. A hint says what the drop will do. No hand ordering while the list is ordered by priority or a date. Reuses the board's pointer-event dragging and its menu fallback.

## Dropped

- **Saved views**: named filters, grouping and ordering. Dropped while Tack has one user: the filters and layout already stay saved in the browser.
