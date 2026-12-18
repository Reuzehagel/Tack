-- An edit that mentions someone already told about the comment (as its issue's assignee, or as the author of the
-- comment it replies to) makes that a mention (TCK-65). Their notification is replaced with a new one: unread,
-- unarchived, the newest in their Inbox, and, through queue_webhook, a delivery for an agent with a webhook. One they
-- already have as a mention stays as it was.
DROP TRIGGER notify_new_mentions;

CREATE TRIGGER notify_new_mentions AFTER UPDATE OF mentions ON issue_events
BEGIN
  INSERT OR REPLACE INTO notifications (user_id, event_id, reason)
    SELECT value, NEW.id, 'mention' FROM json_each(NEW.mentions)
    WHERE value IS NOT NEW.user_id
      AND NOT EXISTS (SELECT 1 FROM notifications WHERE user_id = value AND event_id = NEW.id AND reason = 'mention');
END;
