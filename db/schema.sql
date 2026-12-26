CREATE TABLE agent_sign_in_codes (
  code_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  session_version INTEGER NOT NULL,
  expires_at TEXT NOT NULL
);

CREATE TABLE check_runs (
  id INTEGER PRIMARY KEY,
  repo TEXT NOT NULL,
  head_sha TEXT NOT NULL,
  name TEXT NOT NULL,
  status TEXT NOT NULL,
  conclusion TEXT,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
, url TEXT, started_at TEXT, completed_at TEXT);

CREATE INDEX check_runs_by_commit ON check_runs (repo, head_sha);

CREATE TABLE comment_reactions (
  event_id INTEGER NOT NULL,
  user_id TEXT NOT NULL,
  emoji TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (event_id, user_id, emoji)
);

CREATE TABLE commit_statuses (
  repo TEXT NOT NULL,
  sha TEXT NOT NULL,
  context TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('pending', 'success', 'failure', 'error')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')), url TEXT, status_id INTEGER,
  PRIMARY KEY (repo, sha, context)
);

CREATE TABLE commits (
  repo TEXT NOT NULL,
  sha TEXT NOT NULL,
  message TEXT NOT NULL,
  url TEXT NOT NULL,
  author TEXT,
  pushed_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (repo, sha)
);

CREATE TRIGGER part_commits_delete AFTER DELETE ON commits BEGIN
  INSERT INTO issue_parts (id) SELECT issue_number / 100 FROM issue_commits WHERE repo = OLD.repo AND sha = OLD.sha
    ON CONFLICT (id) DO UPDATE SET version = excluded.version;
END;

CREATE TRIGGER part_commits_insert AFTER INSERT ON commits BEGIN
  INSERT INTO issue_parts (id) SELECT issue_number / 100 FROM issue_commits WHERE repo = NEW.repo AND sha = NEW.sha
    ON CONFLICT (id) DO UPDATE SET version = excluded.version;
END;

CREATE TRIGGER part_commits_update AFTER UPDATE OF repo, sha, pushed_at ON commits BEGIN
  INSERT INTO issue_parts (id) SELECT issue_number / 100 FROM issue_commits WHERE repo = OLD.repo AND sha = OLD.sha
    ON CONFLICT (id) DO UPDATE SET version = excluded.version;
  INSERT INTO issue_parts (id) SELECT issue_number / 100 FROM issue_commits WHERE repo = NEW.repo AND sha = NEW.sha
    ON CONFLICT (id) DO UPDATE SET version = excluded.version;
END;

CREATE TABLE documents (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL CHECK (length(trim(title)) > 0),
  content TEXT NOT NULL DEFAULT '',
  author_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
, icon TEXT, color TEXT CHECK (color IN ('blue', 'purple', 'green', 'orange', 'red')), last_edited_by TEXT);

CREATE TABLE email_deliveries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL,
  event_id INTEGER NOT NULL,
  reason TEXT NOT NULL CHECK (reason IN ('mention', 'assigned'))
);

CREATE TABLE github_app (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  app_id INTEGER NOT NULL,
  slug TEXT NOT NULL,
  html_url TEXT NOT NULL,
  owner TEXT NOT NULL,
  client_id TEXT NOT NULL,
  client_secret TEXT NOT NULL,
  webhook_secret TEXT NOT NULL,
  -- PEM, as GitHub gives it (PKCS#1).
  private_key TEXT NOT NULL,
  -- Linked pull requests move their issues' status (in progress, in review, done). 0 turns that off.
  auto_status INTEGER NOT NULL DEFAULT 1 CHECK (auto_status IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE github_installations (
  id INTEGER PRIMARY KEY,
  account TEXT NOT NULL,
  account_type TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE github_repo_names (
  repo_id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  seen_at TEXT
);

CREATE TABLE github_repos (
  id INTEGER PRIMARY KEY,
  installation_id INTEGER NOT NULL,
  full_name TEXT NOT NULL,
  private INTEGER NOT NULL CHECK (private IN (0, 1)));

CREATE INDEX github_repos_by_name ON github_repos (full_name);

CREATE TABLE invites (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  token_hash TEXT NOT NULL UNIQUE,
  invited_by TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  expires_at TEXT NOT NULL
);

CREATE TABLE issue_commits (
  issue_number INTEGER NOT NULL,
  repo TEXT NOT NULL,
  sha TEXT NOT NULL,
  PRIMARY KEY (issue_number, repo, sha)
);

CREATE INDEX issue_commits_by_commit ON issue_commits (repo, sha);

CREATE TRIGGER part_issue_commits_delete AFTER DELETE ON issue_commits BEGIN
  INSERT INTO issue_parts (id) VALUES (OLD.issue_number / 100) ON CONFLICT (id) DO UPDATE SET version = excluded.version;
END;

CREATE TRIGGER part_issue_commits_insert AFTER INSERT ON issue_commits BEGIN
  INSERT INTO issue_parts (id) VALUES (NEW.issue_number / 100) ON CONFLICT (id) DO UPDATE SET version = excluded.version;
END;

CREATE TRIGGER part_issue_commits_update AFTER UPDATE ON issue_commits BEGIN
  INSERT INTO issue_parts (id) VALUES (OLD.issue_number / 100), (NEW.issue_number / 100) ON CONFLICT (id) DO UPDATE SET version = excluded.version;
END;

CREATE TABLE issue_documents (
  issue_number INTEGER NOT NULL,
  document_id INTEGER NOT NULL,
  PRIMARY KEY (issue_number, document_id)
);

CREATE INDEX issue_documents_by_document ON issue_documents (document_id);

CREATE TRIGGER part_issue_documents_delete AFTER DELETE ON issue_documents BEGIN
  INSERT INTO issue_parts (id) VALUES (OLD.issue_number / 100) ON CONFLICT (id) DO UPDATE SET version = excluded.version;
END;

CREATE TRIGGER part_issue_documents_insert AFTER INSERT ON issue_documents BEGIN
  INSERT INTO issue_parts (id) VALUES (NEW.issue_number / 100) ON CONFLICT (id) DO UPDATE SET version = excluded.version;
END;

CREATE TRIGGER part_issue_documents_update AFTER UPDATE ON issue_documents BEGIN
  INSERT INTO issue_parts (id) VALUES (OLD.issue_number / 100), (NEW.issue_number / 100) ON CONFLICT (id) DO UPDATE SET version = excluded.version;
END;

CREATE TABLE "issue_events" (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  issue_number INTEGER NOT NULL,
  user_id TEXT,
  kind TEXT NOT NULL CHECK (kind IN ('created', 'comment', 'status', 'priority', 'assignee', 'labels', 'parent', 'relation', 'due-date', 'due', 'project', 'pr-merged', 'pr-linked', 'pr-closed', 'pr-moved', 'pr-review', 'pr-checks')),
  body TEXT CHECK ((kind = 'comment') = (body IS NOT NULL)),
  -- A change's old and new value: a status, a priority, a user id or null, a JSON list of label names, a parent's
  -- issue number or null, a relation as JSON { type, number } or null, a day or null, or (pr-merged's to_value) a
  -- pull request as JSON { repo, number, title, url }, with a status, a review's state and reviewer, or its checks.
  from_value TEXT,
  to_value TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  edited_at TEXT,
  parent_id INTEGER,
  mentions TEXT
);

CREATE INDEX issue_events_by_issue ON issue_events (issue_number, id);

CREATE TRIGGER forget_event AFTER DELETE ON issue_events
BEGIN
  DELETE FROM notifications WHERE event_id = OLD.id;
END;

CREATE TRIGGER forget_question AFTER DELETE ON issue_events
BEGIN
  DELETE FROM questions WHERE comment_id = OLD.id;
  UPDATE questions SET answer_event_id = NULL, answer_option = NULL, answered_at = NULL, relayed_by = NULL WHERE answer_event_id = OLD.id;
END;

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
  INSERT OR REPLACE INTO notifications (user_id, event_id, reason)
    SELECT value, NEW.id, 'mention' FROM json_each(NEW.mentions)
    WHERE value IS NOT NEW.user_id
      AND NOT EXISTS (SELECT 1 FROM notifications WHERE user_id = value AND event_id = NEW.id AND reason = 'mention');
END;

CREATE TRIGGER part_issue_events_delete AFTER DELETE ON issue_events BEGIN
  INSERT INTO issue_parts (id) SELECT number / 100 FROM issues WHERE number = OLD.issue_number AND assignee_id = OLD.user_id AND status = 'in-progress'
    AND EXISTS (SELECT 1 FROM users WHERE id = OLD.user_id AND is_agent = 1)
    ON CONFLICT (id) DO UPDATE SET version = excluded.version;
END;

CREATE TRIGGER part_issue_events_insert AFTER INSERT ON issue_events BEGIN
  INSERT INTO issue_parts (id) SELECT number / 100 FROM issues WHERE number = NEW.issue_number AND assignee_id = NEW.user_id AND status = 'in-progress'
    AND EXISTS (SELECT 1 FROM users WHERE id = NEW.user_id AND is_agent = 1)
    ON CONFLICT (id) DO UPDATE SET version = excluded.version;
END;

CREATE TRIGGER part_issue_events_update AFTER UPDATE OF issue_number, user_id, created_at ON issue_events BEGIN
  INSERT INTO issue_parts (id) SELECT number / 100 FROM issues WHERE number = OLD.issue_number AND assignee_id = OLD.user_id AND status = 'in-progress'
    AND EXISTS (SELECT 1 FROM users WHERE id = OLD.user_id AND is_agent = 1)
    ON CONFLICT (id) DO UPDATE SET version = excluded.version;
  INSERT INTO issue_parts (id) SELECT number / 100 FROM issues WHERE number = NEW.issue_number AND assignee_id = NEW.user_id AND status = 'in-progress'
    AND EXISTS (SELECT 1 FROM users WHERE id = NEW.user_id AND is_agent = 1)
    ON CONFLICT (id) DO UPDATE SET version = excluded.version;
END;

CREATE TABLE issue_former_keys (
  key TEXT PRIMARY KEY,
  issue_number INTEGER NOT NULL
);

CREATE INDEX issue_former_keys_by_issue ON issue_former_keys (issue_number);

CREATE TRIGGER part_issue_former_keys_delete AFTER DELETE ON issue_former_keys BEGIN
  INSERT INTO issue_parts (id) VALUES (OLD.issue_number / 100) ON CONFLICT (id) DO UPDATE SET version = excluded.version;
END;

CREATE TRIGGER part_issue_former_keys_insert AFTER INSERT ON issue_former_keys BEGIN
  INSERT INTO issue_parts (id) VALUES (NEW.issue_number / 100) ON CONFLICT (id) DO UPDATE SET version = excluded.version;
END;

CREATE TRIGGER part_issue_former_keys_replace BEFORE INSERT ON issue_former_keys BEGIN
  INSERT INTO issue_parts (id) SELECT issue_number / 100 FROM issue_former_keys WHERE key = NEW.key
    ON CONFLICT (id) DO UPDATE SET version = excluded.version;
END;

CREATE TRIGGER part_issue_former_keys_update AFTER UPDATE ON issue_former_keys BEGIN
  INSERT INTO issue_parts (id) VALUES (OLD.issue_number / 100), (NEW.issue_number / 100) ON CONFLICT (id) DO UPDATE SET version = excluded.version;
END;

CREATE TABLE issue_labels (
  issue_number INTEGER NOT NULL REFERENCES issues (number) ON DELETE CASCADE,
  label_name TEXT NOT NULL REFERENCES labels (name) ON DELETE CASCADE,
  PRIMARY KEY (issue_number, label_name)
);

CREATE TRIGGER part_issue_labels_delete AFTER DELETE ON issue_labels BEGIN
  INSERT INTO issue_parts (id) VALUES (OLD.issue_number / 100) ON CONFLICT (id) DO UPDATE SET version = excluded.version;
END;

CREATE TRIGGER part_issue_labels_insert AFTER INSERT ON issue_labels BEGIN
  INSERT INTO issue_parts (id) VALUES (NEW.issue_number / 100) ON CONFLICT (id) DO UPDATE SET version = excluded.version;
END;

CREATE TRIGGER part_issue_labels_update AFTER UPDATE ON issue_labels BEGIN
  INSERT INTO issue_parts (id) VALUES (OLD.issue_number / 100), (NEW.issue_number / 100) ON CONFLICT (id) DO UPDATE SET version = excluded.version;
END;

CREATE TABLE issue_parts (
  id INTEGER PRIMARY KEY,
  version TEXT NOT NULL DEFAULT (lower(hex(randomblob(6))))
);

CREATE TABLE issue_pull_requests (
  issue_number INTEGER NOT NULL,
  repo TEXT NOT NULL,
  pr_number INTEGER NOT NULL, moves INTEGER NOT NULL DEFAULT 1 CHECK (moves IN (0, 1)),
  PRIMARY KEY (issue_number, repo, pr_number)
);

CREATE INDEX issue_pull_requests_by_pull_request ON issue_pull_requests (repo, pr_number);

CREATE TABLE issue_relations (
  issue_number INTEGER NOT NULL,
  related_number INTEGER NOT NULL CHECK (related_number <> issue_number),
  kind TEXT NOT NULL CHECK (kind IN ('blocks', 'duplicate', 'related')),
  PRIMARY KEY (issue_number, related_number)
);

CREATE INDEX issue_relations_by_related ON issue_relations (related_number);

CREATE UNIQUE INDEX issue_relations_pair ON issue_relations (min(issue_number, related_number), max(issue_number, related_number));

CREATE TRIGGER part_issue_relations_delete AFTER DELETE ON issue_relations BEGIN
  INSERT INTO issue_parts (id) VALUES (OLD.issue_number / 100), (OLD.related_number / 100) ON CONFLICT (id) DO UPDATE SET version = excluded.version;
END;

CREATE TRIGGER part_issue_relations_insert AFTER INSERT ON issue_relations BEGIN
  INSERT INTO issue_parts (id) VALUES (NEW.issue_number / 100), (NEW.related_number / 100) ON CONFLICT (id) DO UPDATE SET version = excluded.version;
END;

CREATE TRIGGER part_issue_relations_update AFTER UPDATE ON issue_relations BEGIN
  INSERT INTO issue_parts (id) VALUES (OLD.issue_number / 100), (OLD.related_number / 100), (NEW.issue_number / 100), (NEW.related_number / 100) ON CONFLICT (id) DO UPDATE SET version = excluded.version;
END;

CREATE TABLE "issues" (
  number INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL CHECK (length(trim(title)) > 0),
  description TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL CHECK (status IN ('backlog', 'todo', 'in-progress', 'in-review', 'done', 'canceled')),
  priority TEXT NOT NULL CHECK (priority IN ('none', 'urgent', 'high', 'medium', 'low')),
  assignee_id TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
, parent_number INTEGER, project_id INTEGER NOT NULL DEFAULT 1, key_number INTEGER, due_date TEXT CHECK (due_date IS date(due_date)), sort_order REAL, completed_at TEXT, agent_call_at TEXT);

CREATE UNIQUE INDEX issues_by_key ON issues (project_id, key_number);

CREATE INDEX issues_by_parent ON issues (parent_number);

CREATE TRIGGER complete_issue AFTER UPDATE OF status ON issues
  WHEN (NEW.status IN ('done', 'canceled')) IS NOT (OLD.status IN ('done', 'canceled'))
BEGIN
  UPDATE issues SET completed_at = CASE WHEN NEW.status IN ('done', 'canceled') THEN strftime('%Y-%m-%dT%H:%M:%fZ', 'now') END
  WHERE number = NEW.number;
END;

CREATE TRIGGER complete_new_issue AFTER INSERT ON issues WHEN NEW.status IN ('done', 'canceled')
BEGIN
  UPDATE issues SET completed_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE number = NEW.number;
END;

CREATE TRIGGER number_moved_issue AFTER UPDATE OF project_id ON issues WHEN NEW.project_id IS NOT OLD.project_id
BEGIN
  INSERT INTO issue_former_keys (key, issue_number) SELECT key || '-' || OLD.key_number, OLD.number FROM projects WHERE id = OLD.project_id;
  UPDATE projects SET next_number = next_number + 1 WHERE id = NEW.project_id;
  UPDATE issues SET key_number = (SELECT next_number - 1 FROM projects WHERE id = NEW.project_id) WHERE number = NEW.number;
END;

CREATE TRIGGER number_new_issue AFTER INSERT ON issues WHEN NEW.key_number IS NULL
BEGIN
  UPDATE projects SET next_number = next_number + 1 WHERE id = NEW.project_id;
  UPDATE issues SET key_number = (SELECT next_number - 1 FROM projects WHERE id = NEW.project_id) WHERE number = NEW.number;
END;

CREATE TRIGGER part_issues_delete AFTER DELETE ON issues BEGIN
  INSERT INTO issue_parts (id) VALUES (OLD.number / 100) ON CONFLICT (id) DO UPDATE SET version = excluded.version;
END;

CREATE TRIGGER part_issues_insert AFTER INSERT ON issues BEGIN
  INSERT INTO issue_parts (id) VALUES (NEW.number / 100) ON CONFLICT (id) DO UPDATE SET version = excluded.version;
END;

CREATE TRIGGER part_issues_update AFTER UPDATE ON issues BEGIN
  INSERT INTO issue_parts (id) VALUES (OLD.number / 100), (NEW.number / 100) ON CONFLICT (id) DO UPDATE SET version = excluded.version;
END;

CREATE TRIGGER place_new_issue AFTER INSERT ON issues WHEN NEW.sort_order IS NULL
BEGIN
  UPDATE issues SET sort_order = coalesce((SELECT min(sort_order) FROM issues WHERE number IS NOT NEW.number), 1) - 1 WHERE number = NEW.number;
END;

CREATE TABLE labels (
  name TEXT PRIMARY KEY,
  color TEXT NOT NULL DEFAULT 'gray' CHECK (color IN ('red', 'orange', 'green', 'blue', 'purple', 'gray'))
);

CREATE TABLE notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL,
  event_id INTEGER NOT NULL,
  -- Why, strongest first; one event tells a person once, for the strongest reason: they're mentioned in a comment,
  -- it replies to their comment, it assigns the issue to them, or it's anything else on an issue assigned to them.
  reason TEXT NOT NULL CHECK (reason IN ('mention', 'reply', 'assigned', 'activity')),
  read_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')), archived_at TEXT,
  UNIQUE (user_id, event_id)
);

CREATE INDEX notifications_by_user ON notifications (user_id, id);

CREATE TRIGGER notify_only_users BEFORE INSERT ON notifications
WHEN NOT EXISTS (SELECT 1 FROM users WHERE id = NEW.user_id)
BEGIN
  SELECT RAISE(IGNORE);
END;

CREATE TRIGGER queue_email AFTER INSERT ON notifications
WHEN NEW.reason IN ('mention', 'assigned') AND EXISTS (SELECT 1 FROM users WHERE id = NEW.user_id AND is_agent = 0)
BEGIN
  INSERT INTO email_deliveries (user_id, event_id, reason) VALUES (NEW.user_id, NEW.event_id, NEW.reason);
END;

CREATE TRIGGER queue_webhook AFTER INSERT ON notifications
WHEN NEW.reason IN ('mention', 'assigned') AND EXISTS (SELECT 1 FROM users WHERE id = NEW.user_id AND webhook_url IS NOT NULL)
BEGIN
  INSERT INTO webhook_deliveries (user_id, event_id, reason) VALUES (NEW.user_id, NEW.event_id, NEW.reason);
END;

CREATE TABLE project_former_keys (
  key TEXT PRIMARY KEY,
  project_id INTEGER NOT NULL
);

CREATE INDEX project_former_keys_by_project ON project_former_keys (project_id);

CREATE TABLE projects (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  key TEXT NOT NULL UNIQUE CHECK (length(key) BETWEEN 2 AND 5 AND key GLOB '[A-Z]*' AND key NOT GLOB '*[^A-Z0-9]*'),
  -- The number the project's next issue gets. Never reused, so an old key never names another issue.
  next_number INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
, archived INTEGER NOT NULL DEFAULT 0 CHECK (archived IN (0, 1)));

CREATE TRIGGER part_projects_delete AFTER DELETE ON projects BEGIN
  INSERT INTO issue_parts (id) SELECT DISTINCT number / 100 FROM issues WHERE project_id = OLD.id
    ON CONFLICT (id) DO UPDATE SET version = excluded.version;
END;

CREATE TRIGGER part_projects_insert AFTER INSERT ON projects BEGIN
  INSERT INTO issue_parts (id) SELECT DISTINCT number / 100 FROM issues WHERE project_id = NEW.id
    ON CONFLICT (id) DO UPDATE SET version = excluded.version;
END;

CREATE TRIGGER part_projects_update AFTER UPDATE OF id, key ON projects WHEN NEW.id IS NOT OLD.id OR NEW.key IS NOT OLD.key BEGIN
  INSERT INTO issue_parts (id) SELECT DISTINCT number / 100 FROM issues WHERE project_id = OLD.id
    ON CONFLICT (id) DO UPDATE SET version = excluded.version;
  INSERT INTO issue_parts (id) SELECT DISTINCT number / 100 FROM issues WHERE project_id = NEW.id
    ON CONFLICT (id) DO UPDATE SET version = excluded.version;
END;

CREATE TABLE pull_request_reviews (
  repo TEXT NOT NULL,
  pr_number INTEGER NOT NULL,
  reviewer_id INTEGER NOT NULL,
  reviewer TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('approved', 'changes_requested', 'commented', 'dismissed')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')), reviewer_bot INTEGER NOT NULL DEFAULT 0 CHECK (reviewer_bot IN (0, 1)), review_id INTEGER,
  PRIMARY KEY (repo, pr_number, reviewer_id)
);

CREATE TABLE pull_requests (
  repo TEXT NOT NULL,
  number INTEGER NOT NULL,
  title TEXT NOT NULL,
  url TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('open', 'closed', 'merged')),
  author TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')), repo_id INTEGER, draft INTEGER NOT NULL DEFAULT 0 CHECK (draft IN (0, 1)), head_sha TEXT, author_id INTEGER, changed_at TEXT,
  PRIMARY KEY (repo, number)
);

CREATE TABLE questions (
  comment_id INTEGER PRIMARY KEY,
  issue_number INTEGER NOT NULL,
  asked_by TEXT NOT NULL,
  asked_of TEXT NOT NULL,
  -- JSON [{ label, reason }], the asker's pick first.
  options TEXT NOT NULL,
  blocking INTEGER NOT NULL CHECK (blocking IN (0, 1)),
  answer_event_id INTEGER,
  -- The option picked, by index, or NULL for an answer in the person's own words.
  answer_option INTEGER,
  answered_at TEXT,
  withdrawn_at TEXT,
  withdrawn_by TEXT
, relayed_by TEXT);

CREATE INDEX questions_by_issue ON questions (issue_number);

CREATE INDEX questions_open_by_asked_of ON questions (asked_of) WHERE answered_at IS NULL AND withdrawn_at IS NULL;

CREATE TRIGGER queue_answered_webhook AFTER UPDATE OF answer_event_id ON questions
WHEN NEW.answer_event_id IS NOT NULL AND NEW.answer_event_id IS NOT OLD.answer_event_id
  AND EXISTS (SELECT 1 FROM users WHERE id = NEW.asked_by AND webhook_url IS NOT NULL)
BEGIN
  INSERT INTO webhook_deliveries (user_id, event_id, reason) VALUES (NEW.asked_by, NEW.answer_event_id, 'answered');
END;

CREATE TABLE sqlite_sequence(name,seq);

CREATE TABLE uploads (
  id TEXT PRIMARY KEY,
  uploaded_by TEXT NOT NULL,
  uploaded_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  last_seen TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  -- NULL means the account can't sign in, like the sample people in db/seed.
  password_hash TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
, avatar_url TEXT, session_version INTEGER NOT NULL DEFAULT 0, token_hash TEXT, is_agent INTEGER NOT NULL DEFAULT 0 CHECK (is_agent IN (0, 1)), github_id INTEGER, github_login TEXT, webhook_url TEXT, webhook_secret TEXT, last_call_at TEXT, is_admin INTEGER NOT NULL DEFAULT 0 CHECK (is_admin IN (0, 1)), email_settings TEXT);

CREATE UNIQUE INDEX users_by_github_id ON users (github_id);

CREATE UNIQUE INDEX users_by_token ON users (token_hash) WHERE token_hash IS NOT NULL;

CREATE TRIGGER part_users_delete AFTER DELETE ON users WHEN OLD.is_agent = 1 BEGIN
  INSERT INTO issue_parts (id) SELECT DISTINCT number / 100 FROM issues WHERE assignee_id = OLD.id AND status = 'in-progress'
    ON CONFLICT (id) DO UPDATE SET version = excluded.version;
END;

CREATE TRIGGER part_users_insert AFTER INSERT ON users WHEN NEW.is_agent = 1 BEGIN
  INSERT INTO issue_parts (id) SELECT DISTINCT number / 100 FROM issues WHERE assignee_id = NEW.id AND status = 'in-progress'
    ON CONFLICT (id) DO UPDATE SET version = excluded.version;
END;

CREATE TRIGGER part_users_update AFTER UPDATE OF id, is_agent ON users WHEN NEW.id IS NOT OLD.id OR NEW.is_agent IS NOT OLD.is_agent BEGIN
  INSERT INTO issue_parts (id) SELECT DISTINCT number / 100 FROM issues WHERE assignee_id = OLD.id AND status = 'in-progress'
    ON CONFLICT (id) DO UPDATE SET version = excluded.version;
  INSERT INTO issue_parts (id) SELECT DISTINCT number / 100 FROM issues WHERE assignee_id = NEW.id AND status = 'in-progress'
    ON CONFLICT (id) DO UPDATE SET version = excluded.version;
END;

CREATE TABLE "webhook_deliveries" (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL,
  event_id INTEGER NOT NULL,
  reason TEXT NOT NULL CHECK (reason IN ('mention', 'assigned', 'answered'))
);
