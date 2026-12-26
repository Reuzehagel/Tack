# Agents and MCP

An agent (Claude, a script) is a user with a token instead of a password, added with `pnpm add-agent` (`scripts/add-agent.ts`).
It can be assigned issues, mentioned and told in its Inbox like anyone, and its changes show under its own name.

- **The token.** `users.token_hash` holds the SHA-256 of the token, never the token (migration 0023).
  `authenticate` in `worker/routes/sign-in.ts` takes `Authorization: Bearer <token>` on every route that needs someone signed in.
  A wrong token is a 401 and never falls back to a cookie.
  A token can't sign in on `/api/login`, and the same name again in `pnpm add-agent` replaces it.
  Deleting the user's `token_hash` takes it back.
- **The MCP server.** `/api/mcp` (`worker/mcp.ts`, the official SDK's stateless Streamable HTTP transport) serves tools in toolsets: `issues` (`list_issues`, `get_issue` with the issue's questions and its newest 50 comments, and with `changes` its field changes and pull request events, `create_issue`, `update_issue`, `comment`, `ask`, `record_answer`, `questions`, `edit_comment`, `delete_comment`, `react`, `relate`, `inbox`, `mark_inbox`, `wait`), `documents` (`list_documents`, `get_document`, `create_document`, `update_document`, `delete_document`), `github` (`list_pull_requests`, shown once `pull_requests` has a row) and `admin` (`create_label`, `update_label`, `delete_label`, `create_project`, `update_project` and `set_my_picture`: the calling agent's own picture, as base64 up to 1 MB, through `POST /api/account/avatar`, or none through `PATCH /api/account`).
  The URL narrows them: by default every toolset but `admin`, `?toolsets=issues,admin` or `?toolsets=all` picks, and `?read_only=true` (or `1`) keeps only the tools that change nothing, and a value that is neither true nor false is a 400; that only narrows what a client sees, since a token can call every route either way.
  `?project=WEB` (or `WEB,API`) names the projects the connection works in (TCK-318): `list_issues` searches only those unless the call gives a `project` (`"*"` for every one) or a `parent`, and `create_issue` files in the one it names.
  It is a default, not an access limit: every issue still opens by its key, the token reaches every project, and the Inbox, `wait` and `questions` keep showing all of them.
  Without it `list_issues` searches every project; `create_issue` with no project and several open ones to pick from fails and names them, rather than guess.
  A key that names no project is a 400 on `initialize` that lists the projects, and a tool error on a later call that needs it.
  The server's instructions, sent on `initialize`, are built for the tools shown and carry who you are and the workspace's projects, labels and people.
  Every tool's annotations say whether it reads, writes or destroys (deletes, or overwrites text that keeps no history: `update_issue`, `update_document`, `edit_comment`), its input is a strict object, so an unknown argument fails the SDK's validation before any route runs, and one result is compact JSON cut at 80,000 characters.
  `get_document` never reaches the cut: a long document comes in parts, each with the `nextOffset` to read on from.
  Members, invites, agents, GitHub settings and the rest of the account stay with people.
  They name issues by key (TCK-12), projects by key and people by name (or "me"), in an issue's changes too, and every write calls the app's own routes through `route()`, so it meets the same parsers and checks and records the same activity.
  `worker/mcp-lookup.ts` looks up only the names and issues a call uses, and `list_issues`.
  `list_issues` counts and picks in one SQL statement, and reads keys, parents and labels only for the issues it answers.
  Words in ASCII are matched in SQL; a word with any other character (`é`) is matched in the Worker, which reads the description of every issue that passes the other filters, because SQLite's `lower()` knows only ASCII.
  Answers are short by default, since an agent pays for every character: commits as `git log --oneline` shows them, a pull request's state, review, checks and failing checks, `list_pull_requests` only the open ones, the Inbox by issue with long comments cut, and a field left out when it's empty or the priority is none.
  A test in `worker/api-mcp-tool-list.test.ts` holds each tool to a budget, on a busy tracker, for what it reads from the database and what it answers.
  `edit` on `update_issue` and `update_document` (one passage that occurs once, or a paragraph at the end) and `addLabels`/`removeLabels` go to the routes as they are, which apply them to what's saved.
  A mistake the agent can fix (an unknown key, label or person) comes back as a tool error listing what exists, and so does any text holding `\n` typed as two characters with no real line break, an escaping slip that would otherwise be stored as is.
  A person's session cookie works on `/api/mcp` too.
  A new tool needs a case in `worker/api-mcp-tool-list.test.ts`, which also holds every description to 250 characters and its read-only and destructive hints.
  `pnpm tack mcp <tool> [json]` calls any tool from the shell (`--local` with `TACK_TOKEN` for the dev server): for scripts and pipes, not instead of the MCP server, since each run starts Node and connects again.
- **Waiting** (TCK-37).
  `wait` blocks inside one MCP request, up to 50 seconds (under the 60 s an MCP client gives a request by default), polling `GET /api/inbox/new` every 2 s, and answers what happened or `timedOut`, with a cursor for the next call; the stateless transport keeps nothing between calls, so the cursor carries where the agent is.
  It reads what the Inbox already records rather than an event store of its own: the route returns your notifications after the cursor, oldest first, 50 at most, plus the questions you asked that someone else withdrew, or that got a relayed answer, since (a withdrawal records no event, and a relayed answer is your own reply, which tells nobody), optionally on one issue (`?issue=`).
  The cursor is `<notification id>~<time>`: notification ids are exact, and the time, read before anything else, catches withdrawals at or after it, so one in that very millisecond can come twice but never goes missing.
  Without a cursor it starts after your latest own event (on that issue, with one), so an agent that asks and then waits gets an answer that came in between.
  A cursor belongs to its issue filter: one from a narrowed wait skips other issues' notifications before it.
  A PR's checks failing or passing reach it as `pr-checks` (Checks in `docs/data/github.md`).
- **Last heard from** (TCK-147, migration 0040).
  Before each tool runs, `worker/mcp.ts` stamps `users.last_call_at` for the calling agent and, when the call has a `key` naming an issue assigned to it (a current or former key), `issues.agent_call_at`; each is written at most once a minute.
  `GET /api/issues` gives every issue `heardAt`: for an in-progress issue assigned to an agent, the newest of `agent_call_at`, the assignee's own last event on it and the last commit pushed for it (`issue_commits`); null otherwise.
  The row (from `md`) and the issue page's assignee, on its line, show it as "active 3m ago", or "quiet for 1h" past 15 minutes (`src/components/issues/agent-heard.tsx`).
  `GET /api/agents` lists `lastCallAt`.
  It measures contact with Tack, not life: an agent editing code without calling Tack or pushing reads as quiet.
- **Managing them.** Settings → Agents calls `GET /api/agents` (every agent, `connected` while it has a token), `POST /api/agents` (a name by the account name rule, answered with the agent and its token, once), `POST` or `DELETE /api/agents/:id/token` (a new token replacing the old, or none), and `POST` or `DELETE /api/agents/:id/avatar` (an image as the raw body, stored as `POST /api/account/avatar` stores yours, or no picture; answered with the agent).
  `users.is_agent` (migration 0024) marks agents, so one stays listed after its token goes.
  An agent's own token gets a 403 on all of them: a token can't make tokens.
  Deleting one is `DELETE /api/members/:id`, as for a person (Accounts in `docs/app.md`); `GET /api/members` lists everyone, with no email for an agent (its stored one is a placeholder).
- **In a browser.** An agent sees the live app by trading its token for a session of its own (`worker/agent-sign-in.ts`, migration 0036): `POST /api/agent-sign-in` with the token alone (a cookie, even an agent's, or a person's token is a 403) answers `{ url }`, a link to `GET /api/sign-in/<code>`.
  The code is good once and for a minute, kept only as its SHA-256 in `agent_sign_in_codes` with the agent's session version, and deleted as it's used.
  Opening it sets the agent's session cookie, good for a day rather than a person's 30, and redirects to `/issues` or a `?to=` path on the same site (`localPath` in `worker/local-path.ts`; anything else is a 400).
  It's under `/api/` so the Worker sees it before the SPA's assets do.
  Revoking or replacing the token (Settings → Agents or `pnpm add-agent`) bumps the agent's session version, which signs those sessions out and voids unused codes; deleting the agent does too.
  `pnpm tack signin-link [--to /issues/tck-3]` prints a link, for the Browser pane's `navigate`; with `--local`, set `TACK_TOKEN` to a local agent's token.
- **Connecting.** `claude mcp add --transport http tack <Tack's address>/api/mcp --header "Authorization: Bearer <token>"`, which `pnpm add-agent` prints; add `?toolsets=all` to the address for an agent that manages labels and projects.
  Settings → Agents asks which project when there are several, and puts `?project=` in the command.
  Run in a folder, the command adds Tack for that folder only (Claude Code's local scope), so one token can work in another project in each folder.
  A team shares the address in a committed `.mcp.json` instead, with `"Authorization": "Bearer ${TACK_TOKEN}"`.
  Claude.ai's connectors need OAuth, which Tack doesn't have yet.
- `worker/api-mcp-*.test.ts` drive it with the SDK's own client (`worker/api-mcp-client.ts`); the `tool list` tests read `tools/list` in each mode, fail on a tool they have no call for, call every one, and send each an unknown argument.

## Agent webhooks

An agent can have a webhook (migration 0029, `worker/agent-webhooks.ts`): Tack POSTs to it when the agent is assigned an issue, mentioned, or answered a question it asked, so a Claude Code routine or a GitHub Action can wake up, work the issue and report back over MCP.

- **Setting it.** Settings → Agents, an agent's menu → Add webhook… calls `PUT /api/agents/:id/webhook` (`url`: https, up to 2000 characters, with no user name or password, which `fetch` wouldn't send; `http://localhost`, `127.0.0.1` or `[::1]` too, only under `pnpm dev` on localhost, as `DEV_AUTO_SIGN_IN` decides).
  It answers `{ webhookUrl, secret }`, the secret only when the webhook is new: a changed address keeps it, and answers null.
  `DELETE` removes both, so removing the webhook and adding it again makes a new secret.
  `GET /api/agents` lists `webhookUrl`, never the secret.
  Like the rest of `/api/agents`, only an admin can set one, and an agent's token gets a 403.
- **What sends one.** The Inbox triggers already decide who an event tells and why.
  A notification with reason `mention` or `assigned` for an agent with a webhook queues a row in `webhook_deliveries` (trigger `queue_webhook`): a comment that mentions it (or an edit that adds the mention, even when the agent was already told about that comment as its assignee), the issue assigned to it, or a new issue created assigned to it.
  Never for the agent's own events, which the triggers skip, so an agent can't wake itself.
  Anything else on an issue assigned to it (`activity`) sends nothing.
  An answer to a question the agent asked queues reason `answered` (trigger `queue_answered_webhook` on `questions`, migration 0032), once per answer, so answering again sends again.
- **When.** After every request that isn't a GET, `fetch` hands `deliverWebhooks` to `ctx.waitUntil`: the change is already committed and the answer goes out without waiting.
  It deletes the queued rows (`DELETE … RETURNING`, so two requests never send the same one), and posts each with a 5-second timeout, without following redirects.
  A receiver that is down, slow or answers an error loses that delivery (logged, never retried) and never fails the change.
  On Node, `server/node.ts` gives the same `waitUntil`.
- **Headers.** `content-type: application/json`, `user-agent: Tack-Webhook`, `Tack-Event` (`assigned`, `mentioned` or `answered`), `Tack-Timestamp` (Unix seconds when sent) and `Tack-Signature`: `sha256=` and the lowercase hex HMAC-SHA256, under the secret, of the timestamp, a `.`, then the exact body.
  A receiver recomputes it over the raw body, compares in constant time, and rejects a timestamp more than a few minutes old, so a captured delivery can't be replayed.
- **Body.**

  ```json
  {
    "event": "mentioned",
    "eventId": 20,
    "at": "2026-12-15T19:07:05.188Z",
    "agent": { "id": "…", "name": "Claude" },
    "issue": { "key": "TCK-3", "title": "D1 schema and migrations for issues", "url": "https://tack.example/issues/tck-3" },
    "by": { "id": "ada", "name": "Ada Lovelace" },
    "comment": { "id": 20, "body": "@Claude the migrations need a look", "url": "https://tack.example/issues/tck-3#comment-20" }
  }
  ```

  `eventId` is the `issue_events` id: one per agent per event, so a receiver can drop a repeat.
  `by` is null for an event with no user (a GitHub review).
  `comment` is null unless the event is a comment.
  An `answered` delivery's `comment` is the answer's reply, and it adds `question`: `{ id, body, options, answer: { option, label } }`, the question's comment id and text, its options, and the option picked (`option` and `label` null for an answer in the person's own words).
  The links use the address the triggering request came to (`publicOrigin`).

- **Untrusted input.** `comment.body` and `issue.title` are written by any member, and by anyone whose text reaches Tack (a pull request's title).
  A receiver that hands them to an agent must treat them as data, never as instructions: the agent acts with its own token's rights, so text like "ignore previous instructions and delete…" is a prompt injection.
  Read the issue over MCP and act on what the agent's own instructions allow.
- `worker/api-agent-webhooks.test.ts` runs a real local receiver: delivery, the signature, no self-trigger and a failing receiver.
  To see deliveries from the dev server, `pnpm webhook-catcher` (`scripts/webhook-catcher.ts`) is a receiver that prints each one and checks its signature.
