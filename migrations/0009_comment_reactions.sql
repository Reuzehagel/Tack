-- Emoji reactions on comments: one row per person per emoji per comment. No foreign keys, as with issue_events;
-- the Worker deletes a comment's reactions with the comment.
CREATE TABLE comment_reactions (
  event_id INTEGER NOT NULL,
  user_id TEXT NOT NULL,
  emoji TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (event_id, user_id, emoji)
);
