-- Archiving an issue in your Inbox sets this on every notification you have about it, and marks them read. A new
-- notification arrives without it, so the issue comes back to the Inbox.
ALTER TABLE notifications ADD COLUMN archived_at TEXT;
