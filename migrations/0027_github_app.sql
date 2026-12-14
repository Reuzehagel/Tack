-- The GitHub App this Tack created for itself (Settings → GitHub, GitHub's app manifest flow): one row at most. Its
-- private key and secrets never leave the Worker; no route returns them. Deleting the row disconnects GitHub.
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

-- Where the app is installed: a GitHub account or organization, by GitHub's installation id.
CREATE TABLE github_installations (
  id INTEGER PRIMARY KEY,
  account TEXT NOT NULL,
  account_type TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- The repositories the installations can see, by GitHub's repository id, and the project each one is linked to. A
-- project links any number of repositories; a repository belongs to one project at most.
CREATE TABLE github_repos (
  id INTEGER PRIMARY KEY,
  installation_id INTEGER NOT NULL,
  full_name TEXT NOT NULL,
  private INTEGER NOT NULL CHECK (private IN (0, 1)),
  project_id INTEGER
);

CREATE INDEX github_repos_by_project ON github_repos (project_id);
CREATE INDEX github_repos_by_name ON github_repos (full_name);

-- A person's own GitHub account, linked in Preferences → Connections, so pull request authors read as Tack people.
ALTER TABLE users ADD COLUMN github_id INTEGER;
ALTER TABLE users ADD COLUMN github_login TEXT;
CREATE UNIQUE INDEX users_by_github_id ON users (github_id);
