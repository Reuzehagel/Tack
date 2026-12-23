# Projects

Every issue is in one project (`issues.project_id`, `projects`).
Its key, like WEB-3, is its project's key and its number in that project (`issues.key_number`); `issues.number` stays the id every route, parent, relation, event and the Inbox use, and the app's URLs use the key in lowercase (`/issues/web-3`, `/projects/web`; capitals open the same page).
Triggers from `migrations/0013_projects.sql` number an issue from its project's `next_number` when it is created, and again when it moves; a move keeps the old key in `issue_former_keys`, so old links still open it.
Numbers are never reused.
The Worker moves an issue with `key_number = NULL` in the same UPDATE, so its old number never clashes in the new project.
Labels, documents, relations and sub-issues are shared across projects.
A move is a `project` event in the issue's activity, from and to holding project ids (migration 0016).
