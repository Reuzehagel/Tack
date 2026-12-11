-- A reply is a comment with the comment it answers as its parent. Replies go one level deep: a parent is never a reply.
ALTER TABLE issue_events ADD COLUMN parent_id INTEGER;
