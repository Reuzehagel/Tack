# Roadmap

Features we've agreed to build. Tick one off when its work is merged into `main`, and note where it's being built while in progress.

- [x] **Projects**: separate issue tracking per project, with keys counted per project (WEB-3). Projects can be renamed, rekeyed (old issue and project links keep working), archived and unarchived, and deleted while empty, from the project page's menu, its sidebar row's right-click menu or ⌘K; a move between projects shows in the activity. Left out: per-project labels, members, icons and colors.
- [x] **Board view**: issues in columns by status, dragged between them to change it. Left out: ordering cards by hand within a column, dragging on touch screens (the long-press menu moves them), and the Blocked badge on cards.
- [x] **Search issues in ⌘K**: type part of a title or a key (`WEB-3`, `web3`, `3`) and jump to the issue, from every project; up to 8, done and canceled below open ones. Left out: searching documents and descriptions.
- [x] **Due dates**: a date on an issue, an overdue filter, and an Inbox entry when one is due. Left out: due dates in the selection bar, sorting by due date, and custom dates from the right-click menu.
- [x] **Account page**: change your own name, password and avatar in the app, not only with `pnpm add-user`. Left out: uploading a picture (it's a URL), and signing out other devices after a password change.
- [x] **Images in issues and comments**: paste or drop a picture, stored in R2. Follow-ups: delete images whose text was removed, resize large ones, open them full size.
- [ ] **GitHub link**: a PR that mentions `TCK-12` shows on the issue, and merging it moves the issue to Done.
- [ ] **Filter menu by field**: one item per field (Status, Priority, Assignee, Labels, Project, and Due date once it lands), each opening a submenu of its values with how many issues have each, plus a search at the top that `F` opens. Today the menu is one flat list of priority, assignee and label checkboxes, with no status or project filter.
- [ ] **More display options**: sub-grouping (status inside assignee, say), completed issues as all, past week or none instead of a switch, show or hide sub-issues and empty groups, and more display properties (project, created, due date).
- [ ] **Drag issues in the list**: drop a row in another group to change that field (status, priority or assignee), and hold Alt over an issue to drop it in as a sub-issue. A hint says what the drop will do. No hand ordering while the list is ordered by priority or a date. Reuses the board's pointer-event dragging and its menu fallback.

## Dropped

- **Saved views**: named filters, grouping and ordering. Dropped while Tack has one user: the filters and layout already stay saved in the browser.
