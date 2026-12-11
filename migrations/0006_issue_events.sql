-- An issue's activity: comments, and changes to its status, priority, assignee and labels, oldest first.
-- No foreign keys: rebuilding the issues table (as 0003 does) would otherwise cascade into this one.
CREATE TABLE issue_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  issue_number INTEGER NOT NULL,
  -- Who did it; null for events from before anyone was recorded.
  user_id TEXT,
  kind TEXT NOT NULL CHECK (kind IN ('created', 'comment', 'status', 'priority', 'assignee', 'labels')),
  -- A comment's text.
  body TEXT CHECK ((kind = 'comment') = (body IS NOT NULL)),
  -- A change's old and new value: a status, a priority, a user id or null, or a JSON list of label names.
  from_value TEXT,
  to_value TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX issue_events_by_issue ON issue_events (issue_number, id);

-- Existing issues get their creation, by nobody in particular.
INSERT INTO issue_events (issue_number, kind, created_at) SELECT number, 'created', created_at FROM issues;
