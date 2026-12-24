# Inbox

The Inbox (`/inbox`, `G` then `I`) is `notifications`, filled by triggers on `issue_events`, not by the Worker: a mention, a reply to your comment, the issue assigned to you, or anything else on an issue assigned to you, never your own events, and never a deleted account (`notify_only_users` drops a notification for an id not in `users`, migration 0035).
An edit that mentions you in a comment you were told about another way (as the assignee, or as the author it replies to) makes it a mention, new and unread (migration 0034); one you have as a mention stays as it was.
An issue reaching its due date has no trigger to fire on, so the Inbox route records it as a `due` event with no user when your Inbox loads on or after that day (the trigger then tells the assignee).
Not a Cron Trigger: Tack stores no time zone, and only the browser knows which day it is for you; the Inbox already reloads every minute.
Every way an event gets recorded tells the same people.

**Email** (TCK-146, migration 0042, `worker/notification-email.ts`) starts from the same notifications: one with reason `mention` or `assigned` for a person (never an agent) queues a row in `email_deliveries` (trigger `queue_email`), and after the request the Worker sends them as it does agent webhooks (`deliverEmails` beside `deliverWebhooks`: deleted as they're read, a refused email logged and never retried).
A mention in a question's comment, asked of that person, is the question email, with the options listed; the rest are a mention or an assignment, each with the comment or the issue's link.
Each kind is off until the person turns it on in Settings → Preferences, which shows them only once Tack can send email (`canEmail` in `worker/email.ts`); `users.email_settings` holds what they set, as JSON, NULL for all off (Nick, 2026-12-20).
With no provider the queue is emptied and nothing sends.
`src/data/inbox.ts` reloads it on the push for any issue (Push in `docs/data/client-stores.md`), every minute and on window focus, and opening an issue marks it read, as does anything new arriving while it's open; marked unread while open, it stays unread.
A row takes its issue's key, title and status from the issue store, since the push skips the tab that changed them.
`GET /api/inbox` holds at most 300 issues, not notifications, so a busy issue never pushes another out: the ones with something unread first, then the ones not archived, then the newest.
Each comes with its newest notification, then the unread ones and the newest fill up to 600.
A row shows its issue's newest notification, except that a comment you hadn't read when the issue's fields changed after it stays on the row, so a small change never hides what someone said (`inboxEntries`).
Archiving takes an issue out of the Inbox into Archived (`?archived=true`) until anything new happens on it: the new notification arrives unarchived, so the issue shows in the Inbox again.
Above the notifications, a pinned "Needs your answer" group lists the open questions asked of you (from `GET /api/questions`, every open question, which `src/data/questions.ts` also hands the "Waiting on" markers and the Reviews merge gate), built from the questions rather than the notifications, so archiving or newer activity never hides one.
An issue in that group has no row below it until the question is answered or withdrawn (`withoutAsked`), and the sidebar's Inbox count is those questions plus the other unread issues.

One person's Inbox entry for one issue, which is unread while any of their notifications on it is, and archived once all of them are:

```mermaid
stateDiagram-v2
  [*] --> Unread: an event by someone else tells you
  state "In the Inbox" as Inbox {
    Unread --> Read: you open the issue, or mark it read
    Read --> Unread: you mark it unread, or a new event or an edit mentioning you tells you
  }
  Inbox --> Archived: you archive it, or answer a question on it (both mark it read)
  Archived --> Unread: a new event or an edit mentioning you tells you
  Archived --> Read: you move it back to the Inbox
  Inbox --> [*]: every event that told you is deleted
  Archived --> [*]: every event that told you is deleted
```

`worker/inbox-triggers.property.test.ts` holds the triggers to these rules: it runs random sequences of what people and an agent do, with due dates reached, relations, GitHub's events and deleted accounts, through the routes' statements, and compares `notifications` and `webhook_deliveries` with a model after every step.
