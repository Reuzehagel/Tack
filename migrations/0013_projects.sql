-- Projects: separate lists of issues. An issue's key is its project's key and its number in that project (WEB-3);
-- issues.number stays the one id the routes, parents, relations, events and the Inbox use.
CREATE TABLE projects (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  key TEXT NOT NULL UNIQUE CHECK (length(key) BETWEEN 2 AND 5 AND key GLOB '[A-Z]*' AND key NOT GLOB '*[^A-Z0-9]*'),
  -- The number the project's next issue gets. Never reused, so an old key never names another issue.
  next_number INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- Every issue so far is a Tack issue and keeps its key, TCK-<number>.
INSERT INTO projects (id, name, key, next_number)
  VALUES (1, 'Tack', 'TCK', 1 + max((SELECT coalesce(max(number), 0) FROM issues), (SELECT coalesce(max(seq), 0) FROM sqlite_sequence WHERE name = 'issues')));

-- A new issue without a project goes to Tack, the first project.
ALTER TABLE issues ADD COLUMN project_id INTEGER NOT NULL DEFAULT 1;
-- The number in the issue's key, counted per project. The triggers below set it.
ALTER TABLE issues ADD COLUMN key_number INTEGER;
UPDATE issues SET key_number = number;
CREATE UNIQUE INDEX issues_by_key ON issues (project_id, key_number);

-- The keys an issue had before it moved to another project, so links to them still find it.
CREATE TABLE issue_former_keys (
  key TEXT PRIMARY KEY,
  issue_number INTEGER NOT NULL
);
CREATE INDEX issue_former_keys_by_issue ON issue_former_keys (issue_number);

-- A new issue takes its project's next number.
CREATE TRIGGER number_new_issue AFTER INSERT ON issues WHEN NEW.key_number IS NULL
BEGIN
  UPDATE projects SET next_number = next_number + 1 WHERE id = NEW.project_id;
  UPDATE issues SET key_number = (SELECT next_number - 1 FROM projects WHERE id = NEW.project_id) WHERE number = NEW.number;
END;

-- A moved issue keeps its old key as a former key and takes its new project's next number. The Worker moves it with
-- key_number set to NULL in the same UPDATE, so its old number never clashes with an issue in the new project.
CREATE TRIGGER number_moved_issue AFTER UPDATE OF project_id ON issues WHEN NEW.project_id IS NOT OLD.project_id
BEGIN
  INSERT INTO issue_former_keys (key, issue_number) SELECT key || '-' || OLD.key_number, OLD.number FROM projects WHERE id = OLD.project_id;
  UPDATE projects SET next_number = next_number + 1 WHERE id = NEW.project_id;
  UPDATE issues SET key_number = (SELECT next_number - 1 FROM projects WHERE id = NEW.project_id) WHERE number = NEW.number;
END;
