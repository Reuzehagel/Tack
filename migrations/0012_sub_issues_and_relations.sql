-- Sub-issues and relations between issues. No foreign keys, as with issue_events: rebuilding the issues table (as 0003
-- does) would cascade into them. Issues are never deleted.

-- The issue this one is a sub-issue of. The Worker refuses a parent that is the issue itself or one of its sub-issues.
ALTER TABLE issues ADD COLUMN parent_number INTEGER;
CREATE INDEX issues_by_parent ON issues (parent_number);

-- At most one relation per pair of issues, stored once: issue_number blocks related_number ('blocks'), is a duplicate
-- of it ('duplicate'), or is related to it ('related', which reads the same both ways).
CREATE TABLE issue_relations (
  issue_number INTEGER NOT NULL,
  related_number INTEGER NOT NULL CHECK (related_number <> issue_number),
  kind TEXT NOT NULL CHECK (kind IN ('blocks', 'duplicate', 'related')),
  PRIMARY KEY (issue_number, related_number)
);
CREATE UNIQUE INDEX issue_relations_pair ON issue_relations (min(issue_number, related_number), max(issue_number, related_number));
CREATE INDEX issue_relations_by_related ON issue_relations (related_number);

-- Changing either one is recorded in the issue's activity, as two new event kinds. SQLite can't change a CHECK, so
-- issue_events is rebuilt, keeping its ids and its counter, and its index and the Inbox triggers from 0011 are
-- created again.
CREATE TABLE issue_events_new (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  issue_number INTEGER NOT NULL,
  user_id TEXT,
  kind TEXT NOT NULL CHECK (kind IN ('created', 'comment', 'status', 'priority', 'assignee', 'labels', 'parent', 'relation')),
  body TEXT CHECK ((kind = 'comment') = (body IS NOT NULL)),
  -- A change's old and new value: a status, a priority, a user id or null, a JSON list of label names, a parent's
  -- issue number or null, or a relation as JSON { type, number } or null.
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
