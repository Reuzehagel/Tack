-- The Inbox: which issue events each person is told about, why, and whether they've read them.
-- The triggers below fill it, so every way an event gets recorded tells the same people. Nobody is told about
-- their own events. No foreign keys, like issue_events; deleting an event deletes its notifications by trigger.
CREATE TABLE notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL,
  event_id INTEGER NOT NULL,
  -- Why, strongest first; one event tells a person once, for the strongest reason: they're mentioned in a comment,
  -- it replies to their comment, it assigns the issue to them, or it's anything else on an issue assigned to them.
  reason TEXT NOT NULL CHECK (reason IN ('mention', 'reply', 'assigned', 'activity')),
  read_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (user_id, event_id)
);

CREATE INDEX notifications_by_user ON notifications (user_id, id);

-- The people a comment mentions, as a JSON list of user ids. The Worker reads them from the text.
ALTER TABLE issue_events ADD COLUMN mentions TEXT;

-- The PATCH route records a change before it updates the issue, so issues.assignee_id is still the old assignee:
-- someone unassigned hears about it as activity.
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

-- A comment edited to mention someone new tells them; one they already heard about stays as it was.
CREATE TRIGGER notify_new_mentions AFTER UPDATE OF mentions ON issue_events
BEGIN
  INSERT OR IGNORE INTO notifications (user_id, event_id, reason)
    SELECT value, NEW.id, 'mention' FROM json_each(NEW.mentions) WHERE value IS NOT NEW.user_id;
END;

CREATE TRIGGER forget_event AFTER DELETE ON issue_events
BEGIN
  DELETE FROM notifications WHERE event_id = OLD.id;
END;
