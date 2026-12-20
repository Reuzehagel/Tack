-- Email for a question asked of you, a mention and an issue assigned to you (TCK-146), from the same notifications the
-- Inbox triggers write. Each mention or assignment of a person (never an agent) queues a row; the Worker sends them
-- after the request that recorded them (worker/notification-email.ts), as it does agent webhooks.
CREATE TABLE email_deliveries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL,
  event_id INTEGER NOT NULL,
  reason TEXT NOT NULL CHECK (reason IN ('mention', 'assigned'))
);

CREATE TRIGGER queue_email AFTER INSERT ON notifications
WHEN NEW.reason IN ('mention', 'assigned') AND EXISTS (SELECT 1 FROM users WHERE id = NEW.user_id AND is_agent = 0)
BEGIN
  INSERT INTO email_deliveries (user_id, event_id, reason) VALUES (NEW.user_id, NEW.event_id, NEW.reason);
END;

-- Which of the three a person switched off in Preferences, as JSON like {"mention":false}; NULL keeps the defaults.
ALTER TABLE users ADD COLUMN email_settings TEXT;
