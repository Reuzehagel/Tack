-- When a comment's text was last changed; null for comments never edited.
ALTER TABLE issue_events ADD COLUMN edited_at TEXT;
