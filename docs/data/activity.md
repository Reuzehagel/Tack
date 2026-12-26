# Activity

An issue's activity is `issue_events`.
The PATCH route records each status, priority, assignee, parent, due date (`due-date`), project and label change itself, before its UPDATE, so a newly tracked field needs a line in `trackedFields` and a sentence and an icon (or null) in `src/components/issues/describe-event.tsx`.
A new event kind also needs the `issue_events` CHECK (see `docs/data/schema-changes.md`) and `IssueEvent` in `src/data/activity.ts`, which holds the feeds.

Comments are Markdown, typed as is in the comment box and shown with the `Markdown` primitive.
A comment with a `parentId` is a reply, one level deep, shown inside its parent's card.
A link to a comment ends in `#comment-<id>`; the feed scrolls to it and flashes its outline.
A comment far from the screen is drawn whole, at its full height, but for its buttons and its thread's reply box, which come once it's within a screen of view and then stay (`src/components/issues/use-near.ts`), so an issue with hundreds of comments opens fast and links and find in page still reach every one.
A load keeps the events it finds unchanged the same objects, and a thread is drawn again only when its own events, a person or one of its relative times ("2m ago") changed.
The issues' reload brings the people list as a new array each time, so what a comment draws reads people from the `People` context there, which stays the same array until someone in it changes, not from `usePeople`.
For the same reason a comment reads no other context or store that changes with the issue list.
A new time a comment shows goes in `agoOf` in `issue-activity.tsx`, or it stops moving on.
A comment mentions someone with "@" and their full name, which the comment box's @ list inserts; the Worker stores who in the event's `mentions` (`worker/inbox.ts`).
