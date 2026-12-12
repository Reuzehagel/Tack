-- Projects can be archived: they leave the sidebar and the new-issue choices, and their issues stay readable.
ALTER TABLE projects ADD COLUMN archived INTEGER NOT NULL DEFAULT 0 CHECK (archived IN (0, 1));

-- The keys a project had before its key changed, so /projects/<old key> still opens it and no other project takes
-- one. Its issues' old keys go to issue_former_keys.
CREATE TABLE project_former_keys (
  key TEXT PRIMARY KEY,
  project_id INTEGER NOT NULL
);
CREATE INDEX project_former_keys_by_project ON project_former_keys (project_id);

-- A new event kind, 'project': an issue moving between projects, from and to holding project ids. SQLite can't
-- change a CHECK, so issue_events is rebuilt as in 0015, keeping its ids, its counter, its index and the Inbox
-- triggers.
CREATE TABLE issue_events_new (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  issue_number INTEGER NOT NULL,
  user_id TEXT,
  kind TEXT NOT NULL CHECK (kind IN ('created', 'comment', 'status', 'priority', 'assignee', 'labels', 'parent', 'relation', 'due-date', 'due', 'project')),
  body TEXT CHECK ((kind = 'comment') = (body IS NOT NULL)),
  -- A change's old and new value: a status, a priority, a user id or null, a JSON list of label names, a parent's
  -- issue number or null, a relation as JSON { type, number } or null, a day or null, or a project id.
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
