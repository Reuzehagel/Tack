-- Deleting an account deletes its notifications, but the Inbox triggers kept telling it of a reply to its comment
-- (TCK-74). A notification for an id not in users is dropped, whichever trigger inserts it; queue_webhook never fires.
CREATE TRIGGER notify_only_users BEFORE INSERT ON notifications
WHEN NOT EXISTS (SELECT 1 FROM users WHERE id = NEW.user_id)
BEGIN
  SELECT RAISE(IGNORE);
END;

DELETE FROM notifications WHERE user_id NOT IN (SELECT id FROM users);
