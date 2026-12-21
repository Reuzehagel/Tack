-- The load test's data (perf/README.md): about 11 times production's size in December 2026 (175 issues, 1,555 events),
-- on a database with the migrations applied and no sample data. Every value is fixed, so the contract lock
-- (perf/contract.ts) sees the same answers on every machine.
INSERT INTO users (id, email, name, is_admin, is_agent, token_hash, github_login, created_at) VALUES
  ('ada', 'ada@tack.test', 'Ada Lovelace', 1, 0, NULL, 'ada-gh', '2026-01-01T00:00:00.000Z'),
  ('grace', 'grace@tack.test', 'Grace Hopper', 0, 0, NULL, 'grace-gh', '2026-01-01T00:00:00.000Z'),
  ('alan', 'alan@tack.test', 'Alan Turing', 0, 0, NULL, NULL, '2026-01-01T00:00:00.000Z'),
  ('linus', 'linus@tack.test', 'Linus Pauling', 0, 0, NULL, NULL, '2026-01-01T00:00:00.000Z'),
  ('barbara', 'barbara@tack.test', 'Barbara Liskov', 0, 0, NULL, NULL, '2026-01-01T00:00:00.000Z'),
  ('edsger', 'edsger@tack.test', 'Edsger Dijkstra', 0, 0, NULL, NULL, '2026-01-01T00:00:00.000Z'),
  -- Tokens tack_perfloadtest_agent_one and _two: local test values, stored as their SHA-256 like any agent's.
  ('claude', 'claude@agents.tack.test', 'Claude', 0, 1, 'f85553eb9403f1f0e0864be5bdaf44ea272a2020451f9b651ad3e76555878859', NULL, '2026-01-01T00:00:00.000Z'),
  ('helper', 'helper@agents.tack.test', 'Helper', 0, 1, '391f4a289174cef29d3e6f3994c234f95d481ff70810903bd9a27d61bf9258bc', NULL, '2026-01-01T00:00:00.000Z');

UPDATE projects SET created_at = '2026-01-01T00:00:00.000Z' WHERE id = 1;
INSERT INTO projects (id, name, key, created_at) VALUES (2, 'Website', 'WEB', '2026-01-01T00:00:00.000Z'), (3, 'Mobile', 'MOB', '2026-01-01T00:00:00.000Z');

INSERT INTO labels (name, color) VALUES
  ('Bug', 'red'), ('Design', 'orange'), ('Feature', 'purple'), ('Infra', 'blue'), ('Docs', 'gray'), ('Perf', 'green'),
  ('Security', 'red'), ('UX', 'orange'), ('API', 'blue'), ('Mobile', 'purple'), ('Tests', 'green'), ('Chore', 'gray');

CREATE TABLE lorem AS SELECT
  'The list should keep its place when an issue moves to another group. Today it jumps to the top, and on a long list ' ||
  'that loses what you were looking at. **Steps:** open the list grouped by status, scroll to the middle, change one ' ||
  'status from the keyboard. Expected: the row moves, the view stays. Actual: the view scrolls to the new group.' || char(10) || char(10) ||
  '- Keep the focused row in view' || char(10) || '- Announce the move to screen readers' || char(10) ||
  '- Leave the scroll position alone otherwise' || char(10) || char(10) ||
  'Some background: the list is virtualized, so a row that leaves the window unmounts and focus falls back to the body. ' ||
  'We could hold the focused id in the store and restore it after the next render, which also fixes the same bug on the ' ||
  'board. See the design notes in the roadmap document, and the earlier discussion on the keyboard shortcuts issue. ' ||
  '`useLayoutEffect` is enough here; nothing needs a timer. Once this lands, the board and the list share the same code ' ||
  'path for keeping focus, and the tests for one cover the other. The edge cases are an empty group, a collapsed group, ' ||
  'and a filter that hides the row after the change, in which case focus should go to the next visible row instead.' AS text;

-- Issue n: about 55% done, an assignee on 8 in 9, a parent on 1 in 10, a due date on 1 in 7, descriptions 0-1,400
-- characters (production averages 620).
INSERT INTO issues (number, title, description, status, priority, assignee_id, parent_number, due_date, sort_order, project_id, created_at, updated_at, agent_call_at)
WITH RECURSIVE s(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM s WHERE n < 2000)
SELECT n,
  CASE n % 6 WHEN 0 THEN 'Keep the list''s place when an issue moves #' WHEN 1 THEN 'Board columns scroll on their own #'
    WHEN 2 THEN 'Faster first load of the issue page #' WHEN 3 THEN 'Labels menu filters as you type #'
    WHEN 4 THEN 'Agents can link a pull request #' ELSE 'Due dates show in the Inbox #' END || n,
  substr((SELECT text FROM lorem), 1, (n * 37) % 1400),
  CASE WHEN n % 100 < 55 THEN 'done' WHEN n % 100 < 62 THEN 'canceled' WHEN n % 100 < 72 THEN 'backlog'
    WHEN n % 100 < 85 THEN 'todo' WHEN n % 100 < 93 THEN 'in-progress' ELSE 'in-review' END,
  CASE n % 5 WHEN 0 THEN 'none' WHEN 1 THEN 'urgent' WHEN 2 THEN 'high' WHEN 3 THEN 'medium' ELSE 'low' END,
  CASE n % 9 WHEN 0 THEN 'ada' WHEN 1 THEN 'grace' WHEN 2 THEN 'alan' WHEN 3 THEN 'linus' WHEN 4 THEN 'barbara'
    WHEN 5 THEN 'edsger' WHEN 6 THEN 'claude' WHEN 7 THEN 'helper' END,
  CASE WHEN n % 10 = 3 AND n > 20 THEN n - (n % 17) - 1 END,
  CASE WHEN n % 7 = 2 THEN date('2026-01-01', '+' || (n / 4) || ' days') END,
  -n,
  CASE WHEN n % 10 < 6 THEN 1 WHEN n % 10 < 9 THEN 2 ELSE 3 END,
  strftime('%Y-%m-%dT%H:%M:%fZ', '2026-01-01', '+' || (n * 200) || ' minutes'),
  strftime('%Y-%m-%dT%H:%M:%fZ', '2026-01-01', '+' || (n * 200 + (n % 50) * 60) || ' minutes'),
  CASE WHEN n % 4 = 0 THEN strftime('%Y-%m-%dT%H:%M:%fZ', '2026-01-01', '+' || (n * 200 + 30) || ' minutes') END
FROM s;
-- The insert trigger stamps the time it ran.
UPDATE issues SET completed_at = updated_at WHERE status IN ('done', 'canceled');

INSERT INTO issue_labels (issue_number, label_name)
WITH l AS (SELECT name, row_number() OVER (ORDER BY name) - 1 AS i FROM labels)
SELECT number, name FROM issues JOIN l ON l.i = number % 12 WHERE number % 3 <> 0
UNION SELECT number, name FROM issues JOIN l ON l.i = (number * 7) % 12 WHERE number % 5 = 0;

INSERT INTO issue_former_keys (key, issue_number) SELECT 'OLD-' || number, number FROM issues WHERE number % 50 = 7;

INSERT INTO issue_relations (issue_number, related_number, kind)
SELECT number, number - 5, CASE number % 3 WHEN 0 THEN 'blocks' WHEN 1 THEN 'related' ELSE 'duplicate' END FROM issues WHERE number % 7 = 1 AND number > 10;

INSERT INTO documents (id, title, content, author_id, created_at, updated_at, icon, color, last_edited_by)
WITH RECURSIVE s(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM s WHERE n < 60)
SELECT n, 'Design note ' || n, (SELECT text || char(10) || char(10) || text FROM lorem),
  CASE n % 3 WHEN 0 THEN 'ada' WHEN 1 THEN 'grace' ELSE 'alan' END,
  strftime('%Y-%m-%dT%H:%M:%fZ', '2026-01-01', '+' || (n * 3000) || ' minutes'),
  strftime('%Y-%m-%dT%H:%M:%fZ', '2026-01-01', '+' || (n * 3000 + 500) || ' minutes'),
  NULL, NULL, CASE WHEN n % 2 = 0 THEN 'grace' END
FROM s;
INSERT INTO issue_documents (issue_number, document_id) SELECT number, number % 60 + 1 FROM issues WHERE number % 10 = 4;

-- Each issue's activity, about 12 events each, inserted oldest first so ids run in time order. The notify_event
-- trigger fills the Inbox from them, as it does for real ones.
CREATE TABLE people (i INTEGER PRIMARY KEY, id TEXT);
INSERT INTO people VALUES (0, 'ada'), (1, 'grace'), (2, 'alan'), (3, 'linus'), (4, 'barbara'), (5, 'edsger'), (6, 'claude'), (7, 'helper');

INSERT INTO issue_events (issue_number, user_id, kind, created_at)
SELECT number, (SELECT id FROM people WHERE i = number % 6), 'created', created_at FROM issues ORDER BY number;

INSERT INTO issue_events (issue_number, user_id, kind, body, from_value, to_value, mentions, created_at)
WITH RECURSIVE e(n, i) AS (SELECT number, 1 FROM issues UNION ALL SELECT n, i + 1 FROM e WHERE i < 2 + (n * 13) % 20)
SELECT n, (SELECT id FROM people WHERE i = (n + e.i) % 8),
  CASE WHEN (n + i) % 10 < 5 THEN 'comment' WHEN (n + i) % 10 = 5 THEN 'status' WHEN (n + i) % 10 = 6 THEN 'priority'
    WHEN (n + i) % 10 = 7 THEN 'assignee' WHEN (n + i) % 10 = 8 THEN 'labels' ELSE 'due-date' END,
  CASE WHEN (n + i) % 10 < 5 THEN substr((SELECT text FROM lorem), 1 + (i * 53) % 200, 40 + (n * i * 31) % 400) END,
  CASE (n + i) % 10 WHEN 5 THEN 'todo' WHEN 6 THEN 'none' WHEN 7 THEN NULL WHEN 8 THEN '[]' WHEN 9 THEN NULL END,
  CASE (n + i) % 10 WHEN 5 THEN 'in-progress' WHEN 6 THEN 'high' WHEN 7 THEN (SELECT id FROM people WHERE i = (n * i) % 8)
    WHEN 8 THEN '["Bug"]' WHEN 9 THEN date('2026-01-01', '+' || (n / 3) || ' days') END,
  CASE WHEN (n + i) % 10 < 5 AND (n * i) % 9 = 0 THEN json_array((SELECT id FROM people WHERE i = (n + 3 * i) % 6)) END,
  strftime('%Y-%m-%dT%H:%M:%fZ', '2026-01-01', '+' || (n * 200 + i * 90) || ' minutes')
FROM e ORDER BY n * 200 + i * 90, n;

UPDATE notifications SET created_at = (SELECT created_at FROM issue_events WHERE id = event_id);
UPDATE notifications SET read_at = created_at WHERE id % 4 <> 0;
UPDATE notifications SET archived_at = created_at WHERE id % 10 = 0;

INSERT INTO comment_reactions (event_id, user_id, emoji, created_at)
SELECT id, (SELECT id FROM people WHERE i = issue_events.id % 8), CASE id % 3 WHEN 0 THEN '👍' WHEN 1 THEN '🎉' ELSE '👀' END, created_at
FROM issue_events WHERE kind = 'comment' AND id % 5 = 0;

-- Open questions, a few answered.
INSERT INTO questions (comment_id, issue_number, asked_by, asked_of, options, blocking, answered_at)
SELECT id, issue_number, user_id, CASE WHEN user_id = 'ada' THEN 'grace' ELSE 'ada' END,
  '[{"label":"Ship it as is","reason":"Smallest change"},{"label":"Wait for the redesign","reason":null}]', id % 2,
  CASE WHEN id % 3 = 0 THEN created_at END
FROM issue_events WHERE kind = 'comment' AND id % 400 = 1;

-- 300 pull requests on a linked repository, with checks, reviews and commits.
INSERT INTO pull_requests (repo, number, title, url, state, author, updated_at, repo_id, draft, head_sha, author_id)
WITH RECURSIVE s(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM s WHERE n < 300)
SELECT 'acme/tack', n, 'Change ' || n, 'https://github.com/acme/tack/pull/' || n,
  CASE n % 4 WHEN 0 THEN 'open' WHEN 1 THEN 'merged' WHEN 2 THEN 'merged' ELSE 'closed' END,
  CASE n % 2 WHEN 0 THEN 'ada-gh' ELSE 'grace-gh' END,
  strftime('%Y-%m-%dT%H:%M:%fZ', '2026-01-01', '+' || (n * 1300) || ' minutes'), 1, CASE WHEN n % 9 = 0 THEN 1 ELSE 0 END, 'sha' || n, 100 + n % 2
FROM s;
INSERT INTO issue_pull_requests (issue_number, repo, pr_number, moves) SELECT (number * 6) % 2000 + 1, repo, number, 1 FROM pull_requests;
INSERT INTO check_runs (id, repo, head_sha, name, status, conclusion, updated_at)
SELECT number * 2, repo, head_sha, 'test', 'completed', CASE WHEN number % 5 = 0 THEN 'failure' ELSE 'success' END, updated_at FROM pull_requests
UNION ALL SELECT number * 2 + 1, repo, head_sha, 'lint', CASE WHEN number % 4 = 0 THEN 'in_progress' ELSE 'completed' END,
  CASE WHEN number % 4 = 0 THEN NULL ELSE 'success' END, updated_at FROM pull_requests;
INSERT INTO pull_request_reviews (repo, pr_number, reviewer_id, reviewer, state, updated_at)
SELECT repo, number, 101 - number % 2, CASE number % 2 WHEN 0 THEN 'grace-gh' ELSE 'ada-gh' END,
  CASE number % 3 WHEN 0 THEN 'approved' WHEN 1 THEN 'changes_requested' ELSE 'commented' END, updated_at
FROM pull_requests WHERE number % 2 = 0;
INSERT INTO commits (repo, sha, message, url, author, pushed_at)
WITH RECURSIVE s(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM s WHERE n < 900)
SELECT 'acme/tack', 'c' || n, 'Commit ' || n, 'https://github.com/acme/tack/commit/c' || n, CASE n % 2 WHEN 0 THEN 'ada-gh' ELSE 'grace-gh' END,
  strftime('%Y-%m-%dT%H:%M:%fZ', '2026-01-01', '+' || (n * 440) || ' minutes')
FROM s;
INSERT INTO issue_commits (issue_number, repo, sha) SELECT (CAST(substr(sha, 2) AS INTEGER) * 2) % 2000 + 1, repo, sha FROM commits;

DROP TABLE lorem;
DROP TABLE people;
