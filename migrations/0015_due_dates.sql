-- An issue's due date: a day written YYYY-MM-DD, with no time and no time zone, or NULL for none. The CHECK refuses
-- anything SQLite wouldn't write back the same, like 2026-02-30.
ALTER TABLE issues ADD COLUMN due_date TEXT CHECK (due_date IS date(due_date));

-- Two new event kinds: 'due-date', someone setting, changing or clearing it (from and to are days or NULL), and 'due',
-- the day it reached (to_value), recorded with no user when the assignee's Inbox loads on or after that day. SQLite
-- can't change a CHECK, so issue_events is rebuilt as in 0012, keeping its ids, its counter, its index and the Inbox
-- triggers.
CREATE TABLE issue_events_new (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  issue_number INTEGER NOT NULL,
  user_id TEXT,
  kind TEXT NOT NULL CHECK (kind IN ('created', 'comment', 'status', 'priority', 'assignee', 'labels', 'parent', 'relation', 'due-date', 'due')),
  body TEXT CHECK ((kind = 'comment') = (body IS NOT NULL)),
  -- A change's old and new value: a status, a priority, a user id or null, a JSON list of label names, a parent's
  -- issue number or null, a relation as JSON { type, number } or null, or a day or null.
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
