# Questions

A question (TCK-28, migration 0032, `worker/routes/questions.ts`) asks one person to pick one of 2 to 4 options, the asker's pick first with a one-line reason each, or to answer in their own words.
Agents ask with the MCP tool `ask`; the app has no ask form yet.

- **A comment plus a row.** `POST /api/issues/:number/questions` (`body`, `options` of `{ label, reason }`, `askedOf` a user id, `blocking`, true by default) writes a comment and its `questions` row (`comment_id`, `asked_by`, `asked_of`, `options` as JSON, `blocking`, `answer_event_id`, `answer_option`, `answered_at`, `withdrawn_at`, `withdrawn_by`) in one batch.
  The comment mentions the person asked, even through an edit, so the Inbox triggers tell them with reason `mention`.
  Only people can be asked, not agents (a 400), so no agent approves what another proposes.
  `parseNewQuestion` and `parseAnswer` in `worker/issue-input.ts` check the bodies, held by `worker/question-input.oracle.test.ts`: the text follows the comment rules, labels (≤ 80 code points) and reasons (≤ 200) are trimmed and need something visible, and no two labels are the same in JavaScript's lowercase.
- **Answering.** `POST /api/issues/:number/questions/:id/answer` takes exactly one of `option` (an index) or `body` (the comment rules), from the person asked only (403 for anyone else, 409 once withdrawn).
  The answer is a reply comment, the option's label or the person's words, and the row points at the latest one: answering again replaces the answer (the feed keeps both) and wakes the asker again.
  The reply tells the asker with reason `reply`.
  Answering also archives the answerer's notifications on the issue, as archiving does, so the mention leaves their Inbox until something new happens there.
  There is no MCP tool to answer for someone.
- **Relaying** (TCK-102, migration 0039).
  When the person asked answers the asker in a chat instead, the asker records it: `POST /api/issues/:number/questions/:id/relay`, the same body as answering, from the asker only (403 for anyone else), while the question is open (409 once answered or withdrawn); the MCP tool `record_answer` takes an option's label or the person's words.
  The reply is the asker's own comment, never the person's, and `questions.relayed_by` holds who recorded it, so the card says "<name> answered in chat (relayed by <agent>)" and `answer.relayedBy` names them (null for an answer given in Tack).
  Everything else moves as for an answer in Tack: the question stops being open (the Inbox's group, Waiting on, the merge gate), the person asked's notifications on the issue are archived, `queue_answered_webhook` sends `answered` (its `by` is the asker), and `wait` reports it as `answered`, since the asker's own reply tells nobody and another session of the same agent may be the one waiting.
  The person asked can still answer in Tack, which replaces it; deleting the reply reopens the question.
- **Triggers.** `forget_question`: deleting the question's comment deletes its row; deleting its answer reply reopens it.
- **Withdrawing.** `DELETE /api/issues/:number/questions/:id`, by the asker or the person asked, while it's unanswered (409 after): it stays in the feed, "Withdrawn by …", and stops blocking.
  Deleting an account withdraws the open questions asked of it, by whoever deleted it.
  Closing an issue leaves its questions alone.
- **Reading them.** `GET /api/questions` lists open ones (unanswered, not withdrawn), newest first; `?all` adds answered and withdrawn ones, `?issue=<number>`, `?askedOf=me` and `?askedBy=me` narrow them.
  Each has its comment's `id` and `body`, its issue's `issueNumber`, `key` and `title`, and the state below.
  An issue's activity carries the same state on the question's comment (`question`, null on other comments): `askedBy`, `askedOf`, `options`, `blocking`, `answer` (`{ eventId, option, label, body, at }` or null), `withdrawnAt` and `withdrawnBy`.
- **Holding the merge.** `pnpm merge` (`scripts/merge.ts`) reads `GET /api/pull-requests` and `GET /api/questions` first and leaves out each PR one of whose issues has an open blocking question, naming it; the rest merge.
  When Tack doesn't answer, it merges nothing.
- **Waking the asker.** An agent that asked, with a webhook, gets an `answered` delivery (Agent webhooks in `docs/data/agents.md`).
  Without one (a local Claude Code session has no address to reach), the MCP tool `wait` blocks until the answer comes, or a withdrawal by someone else.
