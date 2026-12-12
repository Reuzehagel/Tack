# Roadmap

Features we've agreed to build, not yet in Tack. Tick one off when its work is merged into `main`, and note where it's being built while in progress.

Items marked *after projects* touch the sidebar, the issue list or issue keys, which projects is reworking: start them once projects is merged.

- [ ] **Projects**: separate issue tracking per project. *In progress.*
- [ ] **Search issues in ⌘K**: type part of a title or a key and jump to the issue; the command palette only runs actions today. *After projects.*
- [ ] **Board view**: issues in columns by status, dragged between them to change it. *After projects.*
- [ ] **Saved views**: named filters, grouping and ordering ("My urgent bugs"), replacing the one view saved in the browser (`src/data/view.ts`). *After projects.*
- [ ] **Due dates**: a date on an issue, an overdue filter, and an Inbox entry when one is due.
- [ ] **Account page**: change your own name, password and avatar in the app, not only with `pnpm add-user`. *In progress.*
- [x] **Images in issues and comments**: paste or drop a picture, stored in R2. Follow-ups: delete images whose text was removed, resize large ones, open them full size.
- [ ] **GitHub link**: a PR that mentions `TCK-12` shows on the issue, and merging it moves the issue to Done.
