-- What Tack's GitHub App reads besides a pull request's title and state (worker/github.ts): its draft flag, head
-- commit and ids, its reviews, the checks and statuses on its head commit, and the commits that mention an issue.

ALTER TABLE pull_requests ADD COLUMN repo_id INTEGER;
ALTER TABLE pull_requests ADD COLUMN draft INTEGER NOT NULL DEFAULT 0 CHECK (draft IN (0, 1));
ALTER TABLE pull_requests ADD COLUMN head_sha TEXT;
ALTER TABLE pull_requests ADD COLUMN author_id INTEGER;

-- Each reviewer's latest review of a pull request. A comment doesn't replace an approval or a change request (as on
-- GitHub); a dismissal does.
CREATE TABLE pull_request_reviews (
  repo TEXT NOT NULL,
  pr_number INTEGER NOT NULL,
  reviewer_id INTEGER NOT NULL,
  reviewer TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('approved', 'changes_requested', 'commented', 'dismissed')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (repo, pr_number, reviewer_id)
);

-- CI on a commit: check runs (GitHub Actions and other apps) and commit statuses (older CI), read by a pull request
-- through its head commit. The daily sweep drops those untouched for 30 days.
CREATE TABLE check_runs (
  id INTEGER PRIMARY KEY,
  repo TEXT NOT NULL,
  head_sha TEXT NOT NULL,
  name TEXT NOT NULL,
  status TEXT NOT NULL,
  conclusion TEXT,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX check_runs_by_commit ON check_runs (repo, head_sha);

CREATE TABLE commit_statuses (
  repo TEXT NOT NULL,
  sha TEXT NOT NULL,
  context TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('pending', 'success', 'failure', 'error')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (repo, sha, context)
);

-- Commits pushed to a branch whose message mentions an issue's key, and the issues each mentions.
CREATE TABLE commits (
  repo TEXT NOT NULL,
  sha TEXT NOT NULL,
  message TEXT NOT NULL,
  url TEXT NOT NULL,
  author TEXT,
  pushed_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (repo, sha)
);

CREATE TABLE issue_commits (
  issue_number INTEGER NOT NULL,
  repo TEXT NOT NULL,
  sha TEXT NOT NULL,
  PRIMARY KEY (issue_number, repo, sha)
);
CREATE INDEX issue_commits_by_commit ON issue_commits (repo, sha);

-- Four event kinds, all recorded with no user: 'pr-linked' (a pull request mentions the issue now; to_value the PR as
-- JSON { repo, number, title, url }), 'pr-closed' (closed without merging; the same), 'pr-moved' (the PR moved the
-- issue to In Progress or In Review; from_value the old status, to_value the PR with its "status") and 'pr-review' (an
-- approval or a change request; to_value the PR with "state" and "reviewer"). SQLite can't change a CHECK, so
-- issue_events is rebuilt as in 0018, keeping its ids, its counter, its index and the Inbox triggers.
CREATE TABLE issue_events_new (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  issue_number INTEGER NOT NULL,
  user_id TEXT,
  kind TEXT NOT NULL CHECK (kind IN ('created', 'comment', 'status', 'priority', 'assignee', 'labels', 'parent', 'relation', 'due-date', 'due', 'project', 'pr-merged', 'pr-linked', 'pr-closed', 'pr-moved', 'pr-review')),
  body TEXT CHECK ((kind = 'comment') = (body IS NOT NULL)),
  -- A change's old and new value: a status, a priority, a user id or null, a JSON list of label names, a parent's
  -- issue number or null, a relation as JSON { type, number } or null, a day or null, or (pr-merged's to_value) a
  -- pull request as JSON { repo, number, title, url }, with a status, or a review's state and reviewer.
  from_value TEXT,
  to_value TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  edited_at TEXT,
  parent_id INTEGER,
  mentions TEXT
);

INSERT INTO issue_events_new (id, issue_number, user_id, kind, body, from_value, to_value, created_at, edited_at, parent_id, mentions)
  SELECT id, issue_number, user_id, kind, body, from_value, to_value, created_at, edited_at, parent_id, mentions FROM issue_events;

DELETE FROM sqlite_sequence WHERE name = 'issue_events_new';
INSERT INTO sqlite_sequence (name, seq) SELECT 'issue_events_new', seq FROM sqlite_sequence WHERE name = 'issue_events';

DROP TABLE issue_events;
ALTER TABLE issue_events_new RENAME TO issue_events;

CREATE INDEX issue_events_by_issue ON issue_events (issue_number, id);

CREATE TRIGGER notify_event AFTER INSERT ON issue_events
BEGIN
  INSERT OR IGNORE INTO notifications (user_id, event_id, reason)
    SELECT value, NEW.id, 'mention' FROM json_each(NEW.mentions) WHERE value IS NOT NEW.user_id;
  INSERT OR IGNORE INTO notifications (user_id, event_id, reason)
    SELECT user_id, NEW.id, 'reply' FROM issue_events WHERE id = NEW.parent_id AND user_id IS NOT NEW.user_id;
  INSERT OR IGNORE INTO notifications (user_id, event_id, reason)
    SELECT NEW.to_value, NEW.id, 'assigned' WHERE NEW.kind = 'assignee' AND NEW.to_value IS NOT NULL AND NEW.to_value IS NOT NEW.user_id;
  INSERT OR IGNORE INTO notifications (user_id, event_id, reason)
    SELECT assignee_id, NEW.id, CASE NEW.kind WHEN 'created' THEN 'assigned' ELSE 'activity' END
    FROM issues WHERE number = NEW.issue_number AND assignee_id IS NOT NULL AND assignee_id IS NOT NEW.user_id;
END;

CREATE TRIGGER notify_new_mentions AFTER UPDATE OF mentions ON issue_events
BEGIN
  INSERT OR IGNORE INTO notifications (user_id, event_id, reason)
    SELECT value, NEW.id, 'mention' FROM json_each(NEW.mentions) WHERE value IS NOT NEW.user_id;
END;

CREATE TRIGGER forget_event AFTER DELETE ON issue_events
BEGIN
  DELETE FROM notifications WHERE event_id = OLD.id;
END;
