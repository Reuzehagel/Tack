-- An agent (Claude, a script) is a user with a token instead of a password, added with `pnpm add-agent`. The Worker
-- takes `Authorization: Bearer <token>` on every /api route and /api/mcp, and stores only the token's SHA-256 (hex).
ALTER TABLE users ADD COLUMN token_hash TEXT;
CREATE UNIQUE INDEX users_by_token ON users (token_hash) WHERE token_hash IS NOT NULL;
