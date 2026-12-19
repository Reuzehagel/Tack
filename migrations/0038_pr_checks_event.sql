-- A new event kind, 'pr-checks' (TCK-89), recorded with no user: a pull request's combined checks on its head commit
-- became failing, or passing once all finished; to_value the PR as JSON { repo, number, title, url } with "checks"
-- (failing or passing) and "sha". SQLite can't change a CHECK, so issue_events is rebuilt as in 0028, keeping its ids,
-- its counter, its index and its triggers.
CREATE TABLE issue_events_new (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  issue_number INTEGER NOT NULL,
  user_id TEXT,
  kind TEXT NOT NULL CHECK (kind IN ('created', 'comment', 'status', 'priority', 'assignee', 'labels', 'parent', 'relation', 'due-date', 'due', 'project', 'pr-merged', 'pr-linked', 'pr-closed', 'pr-moved', 'pr-review', 'pr-checks')),
  body TEXT CHECK ((kind = 'comment') = (body IS NOT NULL)),
  -- A change's old and new value: a status, a priority, a user id or null, a JSON list of label names, a parent's
  -- issue number or null, a relation as JSON { type, number } or null, a day or null, or (pr-merged's to_value) a
  -- pull request as JSON { repo, number, title, url }, with a status, a review's state and reviewer, or its checks.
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

CREATE TRIGGER forget_event AFTER DELETE ON issue_events
BEGIN
  DELETE FROM notifications WHERE event_id = OLD.id;
END;

CREATE TRIGGER forget_question AFTER DELETE ON issue_events
BEGIN
  DELETE FROM questions WHERE comment_id = OLD.id;
  UPDATE questions SET answer_event_id = NULL, answer_option = NULL, answered_at = NULL WHERE answer_event_id = OLD.id;
END;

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
  INSERT OR REPLACE INTO notifications (user_id, event_id, reason)
    SELECT value, NEW.id, 'mention' FROM json_each(NEW.mentions)
    WHERE value IS NOT NEW.user_id
      AND NOT EXISTS (SELECT 1 FROM notifications WHERE user_id = value AND event_id = NEW.id AND reason = 'mention');
END;
