-- Issue numbers are the public key (TCK-<number>), so they never get reused.
CREATE TABLE issues (
  number INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL CHECK (length(trim(title)) > 0),
  description TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL CHECK (status IN ('backlog', 'todo', 'in-progress', 'done', 'canceled')),
  priority TEXT NOT NULL CHECK (priority IN ('none', 'urgent', 'high', 'medium', 'low')),
  assignee_id TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- Colors are names from the label-* tokens in src/design-system/tokens.css.
CREATE TABLE labels (
  name TEXT PRIMARY KEY,
  color TEXT NOT NULL DEFAULT 'gray' CHECK (color IN ('red', 'orange', 'green', 'blue', 'purple', 'gray'))
);

CREATE TABLE issue_labels (
  issue_number INTEGER NOT NULL REFERENCES issues (number) ON DELETE CASCADE,
  label_name TEXT NOT NULL REFERENCES labels (name) ON DELETE CASCADE,
  PRIMARY KEY (issue_number, label_name)
);
