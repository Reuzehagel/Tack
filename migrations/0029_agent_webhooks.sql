-- An agent's webhook (Settings → Agents): Tack POSTs to the URL when the agent is assigned an issue or mentioned, signed
-- with the secret (HMAC-SHA256), so a routine or an Action can wake up and work the issue. The secret is shown once when
-- the URL is set and kept to sign with: it can't be stored as a hash.
ALTER TABLE users ADD COLUMN webhook_url TEXT;
ALTER TABLE users ADD COLUMN webhook_secret TEXT;

-- Deliveries waiting to be sent. The Inbox triggers already decide who an event tells and why, so a notification that
-- assigns or mentions an agent with a webhook queues one here, and the Worker sends and deletes them after the request
-- that recorded it (worker/agent-webhooks.ts). Never your own events: the Inbox triggers skip those already.
CREATE TABLE webhook_deliveries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL,
  event_id INTEGER NOT NULL,
  reason TEXT NOT NULL CHECK (reason IN ('mention', 'assigned'))
);

CREATE TRIGGER queue_webhook AFTER INSERT ON notifications
WHEN NEW.reason IN ('mention', 'assigned') AND EXISTS (SELECT 1 FROM users WHERE id = NEW.user_id AND webhook_url IS NOT NULL)
BEGIN
  INSERT INTO webhook_deliveries (user_id, event_id, reason) VALUES (NEW.user_id, NEW.event_id, NEW.reason);
END;
