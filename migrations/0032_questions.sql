-- Questions (TCK-28): a comment that asks one person to pick one of 2 to 4 options, the asker's pick first, or answer in
-- their own words. The comment is the question's text and mentions the person asked, so the Inbox triggers tell them;
-- this row, keyed by the comment's id, holds the rest. An answer is a reply comment by the person asked, and the row
-- points at the latest one. No foreign keys, like issue_events.
CREATE TABLE questions (
  comment_id INTEGER PRIMARY KEY,
  issue_number INTEGER NOT NULL,
  asked_by TEXT NOT NULL,
  asked_of TEXT NOT NULL,
  -- JSON [{ label, reason }], the asker's pick first.
  options TEXT NOT NULL,
  blocking INTEGER NOT NULL CHECK (blocking IN (0, 1)),
  answer_event_id INTEGER,
  -- The option picked, by index, or NULL for an answer in the person's own words.
  answer_option INTEGER,
  answered_at TEXT,
  withdrawn_at TEXT,
  withdrawn_by TEXT
);

CREATE INDEX questions_by_issue ON questions (issue_number);
CREATE INDEX questions_open_by_asked_of ON questions (asked_of) WHERE answered_at IS NULL AND withdrawn_at IS NULL;

-- Deleting the question's comment deletes the question; deleting its answer reply reopens it.
CREATE TRIGGER forget_question AFTER DELETE ON issue_events
BEGIN
  DELETE FROM questions WHERE comment_id = OLD.id;
  UPDATE questions SET answer_event_id = NULL, answer_option = NULL, answered_at = NULL WHERE answer_event_id = OLD.id;
END;

-- Webhook deliveries gain the reason answered. The table is a queue the Worker empties after each request, but its rows
-- are copied anyway. queue_webhook names the table, so it goes first and comes back unchanged.
DROP TRIGGER queue_webhook;

CREATE TABLE webhook_deliveries_new (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL,
  event_id INTEGER NOT NULL,
  reason TEXT NOT NULL CHECK (reason IN ('mention', 'assigned', 'answered'))
);

INSERT INTO webhook_deliveries_new (id, user_id, event_id, reason) SELECT id, user_id, event_id, reason FROM webhook_deliveries;

DROP TABLE webhook_deliveries;
ALTER TABLE webhook_deliveries_new RENAME TO webhook_deliveries;

CREATE TRIGGER queue_webhook AFTER INSERT ON notifications
WHEN NEW.reason IN ('mention', 'assigned') AND EXISTS (SELECT 1 FROM users WHERE id = NEW.user_id AND webhook_url IS NOT NULL)
BEGIN
  INSERT INTO webhook_deliveries (user_id, event_id, reason) VALUES (NEW.user_id, NEW.event_id, NEW.reason);
END;

-- An answer, first or new, wakes the asker when it's an agent with a webhook. The event is the answer's reply comment.
CREATE TRIGGER queue_answered_webhook AFTER UPDATE OF answer_event_id ON questions
WHEN NEW.answer_event_id IS NOT NULL AND NEW.answer_event_id IS NOT OLD.answer_event_id
  AND EXISTS (SELECT 1 FROM users WHERE id = NEW.asked_by AND webhook_url IS NOT NULL)
BEGIN
  INSERT INTO webhook_deliveries (user_id, event_id, reason) VALUES (NEW.asked_by, NEW.answer_event_id, 'answered');
END;
