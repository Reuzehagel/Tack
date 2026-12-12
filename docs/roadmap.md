# Roadmap

Features we've agreed to build. Tick one off when its work is merged into `main`, and note where it's being built while in progress.

- [x] **Projects**: separate issue tracking per project, with keys counted per project (WEB-3). Left out of the first version: renaming, deleting or archiving projects, changing a key, per-project labels, members, icons and colors, and recording a move in the activity.
- [x] **Board view**: issues in columns by status, dragged between them to change it. Left out: ordering cards by hand within a column, dragging on touch screens (the long-press menu moves them), and the Blocked badge on cards.
- [x] **Search issues in ⌘K**: type part of a title or a key (`WEB-3`, `web3`, `3`) and jump to the issue, from every project; up to 8, done and canceled below open ones. Left out: searching documents and descriptions.
- [ ] **Due dates**: a date on an issue, an overdue filter, and an Inbox entry when one is due.
- [x] **Account page**: change your own name, password and avatar in the app, not only with `pnpm add-user`. Left out: uploading a picture (it's a URL), and signing out other devices after a password change.
- [x] **Images in issues and comments**: paste or drop a picture, stored in R2. Follow-ups: delete images whose text was removed, resize large ones, open them full size.
- [ ] **GitHub link**: a PR that mentions `TCK-12` shows on the issue, and merging it moves the issue to Done.

## Dropped

- **Saved views**: named filters, grouping and ordering. Dropped while Tack has one user: the filters and layout already stay saved in the browser.
