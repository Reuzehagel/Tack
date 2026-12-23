# Data

Issues, their activity and the Inbox live in D1 (binding `DB`), served by the Worker (`worker/index.ts`).
The client keeps a copy in the stores in `src/data/`, which call the Worker through `api()` in `src/data/api.ts`.

Read the file for each thing your change touches; most changes need one or two.

- [`data/routes.md`](data/routes.md): adding or changing a route: the route table, the 403s, and what each endpoint takes and answers (issues, projects, labels, comments, uploads, export and import, accounts, invites, admins).
  `grep -n '<path>' docs/data/routes.md` finds one endpoint.
- [`data/route-checks.md`](data/route-checks.md): with any route or request-body change: the `worker/api-*.test.ts` tests, closing races, and the body parsers and limits.
- [`data/github.md`](data/github.md): the GitHub App, the webhook, pull requests, reviews, checks, commits, merging.
- [`data/agents.md`](data/agents.md): agent tokens, the MCP server and its tools, `wait`, agents in a browser, agent webhooks.
- [`data/projects.md`](data/projects.md): issue keys and numbers, and moving an issue between projects.
- [`data/activity.md`](data/activity.md): what `issue_events` records, a new event kind, comments and mentions.
- [`data/questions.md`](data/questions.md): asking, answering, relaying and withdrawing, and how a question holds a merge.
- [`data/inbox.md`](data/inbox.md): the triggers that fill `notifications`, notification email, archiving.
- [`data/uploads.md`](data/uploads.md): images in text, and the sweep that deletes unused ones.
- [`data/client-stores.md`](data/client-stores.md): the stores in `src/data/`, saving and merging text, drafts, and push to open tabs.
- [`data/schema-changes.md`](data/schema-changes.md): every migration: numbering, `db/schema.sql`, leaving the previous Worker working, rebuilding a table to change a CHECK.
- [`data/rolling-back.md`](data/rolling-back.md): a deploy broke the live site.
