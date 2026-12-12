-- GitHub pull requests that mention an issue's key (POST /api/github/webhook). One row per pull request, as its
-- latest delivery described it, and one link per issue it mentions now.
CREATE TABLE pull_requests (
  repo TEXT NOT NULL,
  number INTEGER NOT NULL,
  title TEXT NOT NULL,
  url TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('open', 'closed', 'merged')),
  author TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (repo, number)
);

CREATE TABLE issue_pull_requests (
  issue_number INTEGER NOT NULL,
  repo TEXT NOT NULL,
  pr_number INTEGER NOT NULL,
  PRIMARY KEY (issue_number, repo, pr_number)
);

CREATE INDEX issue_pull_requests_by_pull_request ON issue_pull_requests (repo, pr_number);

-- A new event kind, 'pr-merged': a merged pull request moved the issue to Done, recorded with no user. from_value is
-- the status it left, to_value the pull request. SQLite can't change a CHECK, so issue_events is rebuilt as in 0015,
-- keeping its ids, its counter, its index and the Inbox triggers.
-- 'project' is 0016's kind (project management, moving an issue between projects): 0016 rebuilds this CHECK first,
-- so this list keeps its kinds too. On a branch without 0016 it allows a kind nothing records yet.
CREATE TABLE issue_events_new (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  issue_number INTEGER NOT NULL,
  user_id TEXT,
  kind TEXT NOT NULL CHECK (kind IN ('created', 'comment', 'status', 'priority', 'assignee', 'labels', 'parent', 'relation', 'due-date', 'due', 'project', 'pr-merged')),
  body TEXT CHECK ((kind = 'comment') = (body IS NOT NULL)),
  -- A change's old and new value: a status, a priority, a user id or null, a JSON list of label names, a parent's
  -- issue number or null, a relation as JSON { type, number } or null, a day or null, or (pr-merged's to_value) a
  -- pull request as JSON { repo, number, title, url }.
  from_value TEXT,
  to_value TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  edited_at TEXT,
  parent_id INTEGER,
  mentions TEXT
);

INSERT INTO issue_events_new (id, issue_number, user_id, kind, body, from_value, to_value, created_at, edited_at, parent_id, mentions)
  SELECT id, issue_number, user_id, kind, body, from_value, to_value, created_at, edited_at, parent_id, mentions FROM issue_events;

DELETE FROM sqlite_sequence WHERE name = 'issue_events_new';
INSERT INTO sqlite_sequence (name, seq) SELECT 'issue_events_new', seq FROM sqlite_sequence WHERE name = 'issue_events';

DROP TABLE issue_events;
ALTER TABLE issue_events_new RENAME TO issue_events;

CREATE INDEX issue_events_by_issue ON issue_events (issue_number, id);

CREATE TRIGGER notify_event AFTER INSERT ON issue_events
BEGIN
  INSERT OR IGNORE INTO notifications (user_id, event_id, reason)
    SELECT value, NEW.id, 'mention' FROM json_each(NEW.mentions) WHERE value IS NOT NEW.user_id;
  INSERT OR IGNORE INTO notifications (user_id, event_id, reason)
    SELECT user_id, NEW.id, 'reply' FROM issue_events WHERE id = NEW.parent_id AND user_id IS NOT NEW.user_id;
  INSERT OR IGNORE INTO notifications (user_id, event_id, reason)
    SELECT NEW.to_value, NEW.id, 'assigned' WHERE NEW.kind = 'assignee' AND NEW.to_value IS NOT NULL AND NEW.to_value IS NOT NEW.user_id;
  INSERT OR IGNORE INTO notifications (user_id, event_id, reason)
    SELECT assignee_id, NEW.id, CASE NEW.kind WHEN 'created' THEN 'assigned' ELSE 'activity' END
    FROM issues WHERE number = NEW.issue_number AND assignee_id IS NOT NULL AND assignee_id IS NOT NEW.user_id;
END;

CREATE TRIGGER notify_new_mentions AFTER UPDATE OF mentions ON issue_events
BEGIN
  INSERT OR IGNORE INTO notifications (user_id, event_id, reason)
    SELECT value, NEW.id, 'mention' FROM json_each(NEW.mentions) WHERE value IS NOT NEW.user_id;
END;

CREATE TRIGGER forget_event AFTER DELETE ON issue_events
BEGIN
  DELETE FROM notifications WHERE event_id = OLD.id;
END;
