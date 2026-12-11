-- Adds the 'in-review' status. SQLite can't change a CHECK, so the issues table is rebuilt.
-- Dropping issues deletes its rows, which cascades to issue_labels, so the label links are kept
-- aside and put back, and the number counter carries over so numbers are never reused.
PRAGMA defer_foreign_keys = on;

CREATE TABLE issue_labels_backup AS SELECT * FROM issue_labels;

CREATE TABLE issues_new (
  number INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL CHECK (length(trim(title)) > 0),
  description TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL CHECK (status IN ('backlog', 'todo', 'in-progress', 'in-review', 'done', 'canceled')),
  priority TEXT NOT NULL CHECK (priority IN ('none', 'urgent', 'high', 'medium', 'low')),
  assignee_id TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

INSERT INTO issues_new (number, title, description, status, priority, assignee_id, created_at, updated_at)
  SELECT number, title, description, status, priority, assignee_id, created_at, updated_at FROM issues;

DELETE FROM sqlite_sequence WHERE name = 'issues_new';
INSERT INTO sqlite_sequence (name, seq) SELECT 'issues_new', seq FROM sqlite_sequence WHERE name = 'issues';

DROP TABLE issues;
ALTER TABLE issues_new RENAME TO issues;

INSERT OR IGNORE INTO issue_labels SELECT * FROM issue_labels_backup;
DROP TABLE issue_labels_backup;
