# Activity

An issue's activity is `issue_events`.
The PATCH route records each status, priority, assignee, parent, due date (`due-date`), project and label change itself, before its UPDATE, so a newly tracked field needs a line in `trackedFields` and a sentence and an icon (or null) in `src/components/issues/describe-event.tsx`.
A new event kind also needs the `issue_events` CHECK (see `docs/data/schema-changes.md`) and `IssueEvent` in `src/data/activity.ts`, which holds the feeds.

Comments are Markdown, typed as is in the comment box and shown with the `Markdown` primitive.
A comment with a `parentId` is a reply, one level deep, shown inside its parent's card.
A link to a comment ends in `#comment-<id>`; the feed scrolls to it and flashes its outline.
A comment mentions someone with "@" and their full name, which the comment box's @ list inserts; the Worker stores who in the event's `mentions` (`worker/inbox.ts`).
