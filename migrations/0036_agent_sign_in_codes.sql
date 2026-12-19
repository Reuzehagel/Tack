-- One-time sign-in links an agent makes with its token, to open the app in a browser (worker/agent-sign-in.ts). Only
-- the code's SHA-256 is kept. A code is good once, until expires_at (a minute), and only while the agent is still at
-- the session version it was made at, so revoking or replacing the token in between voids it.
CREATE TABLE agent_sign_in_codes (
  code_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  session_version INTEGER NOT NULL,
  expires_at TEXT NOT NULL
);
