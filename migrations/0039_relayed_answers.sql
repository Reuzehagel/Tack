-- An answer the person gave the asker elsewhere, in a chat, recorded by the asker (TCK-102): relayed_by is who recorded
-- it, NULL for an answer the person gave in Tack. The answer reply is then the asker's comment, never the person's.
ALTER TABLE questions ADD COLUMN relayed_by TEXT;

-- Deleting the answer reply reopens the question, relayed or not.
DROP TRIGGER forget_question;

CREATE TRIGGER forget_question AFTER DELETE ON issue_events
BEGIN
  DELETE FROM questions WHERE comment_id = OLD.id;
  UPDATE questions SET answer_event_id = NULL, answer_option = NULL, answered_at = NULL, relayed_by = NULL WHERE answer_event_id = OLD.id;
END;
