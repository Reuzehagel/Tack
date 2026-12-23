-- What tells a late or repeated GitHub delivery from a new one, and a renamed repository from another (TCK-216, TCK-222).
-- When GitHub last changed the pull request, from the newest delivery stored. Tack's own time of storing stands in for
-- the rows here now: GitHub changed them before it, and changes them next after it.
ALTER TABLE pull_requests ADD COLUMN changed_at TEXT;
UPDATE pull_requests SET changed_at = substr(updated_at, 1, 19) || 'Z';

-- GitHub's id of the review that gave the reviewer's last approval, change request or dismissal; ids only grow.
ALTER TABLE pull_request_reviews ADD COLUMN review_id INTEGER;

-- GitHub's id of the status stored; ids only grow.
ALTER TABLE commit_statuses ADD COLUMN status_id INTEGER;

-- Each repository's name now, by GitHub's id, and when GitHub had last changed the repository in the delivery it came from.
CREATE TABLE github_repo_names (
  repo_id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  seen_at TEXT
);
