-- Accounts, added with `pnpm add-user`; there is no sign-up. issues.assignee_id holds a users.id,
-- checked by the Worker on every write (SQLite can't add a foreign key to an existing column).
CREATE TABLE users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  -- NULL means the account can't sign in, like the sample people in db/seed.
  password_hash TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
