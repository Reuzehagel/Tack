-- Invites from Settings → Members: a link that lets one email make its account. Only the token's SHA-256 is kept, as
-- for an agent's token; inviting the same email again replaces its link. Accepting one deletes it.
CREATE TABLE invites (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  token_hash TEXT NOT NULL UNIQUE,
  invited_by TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  expires_at TEXT NOT NULL
);
