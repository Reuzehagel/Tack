-- Each session cookie carries the version it was made at (worker/auth.ts), and the Worker refuses one that isn't the
-- user's current version. A password change, "Sign out other devices" and `pnpm add-user` bump it.
-- 0017: 0016 is reserved for project management.
ALTER TABLE users ADD COLUMN session_version INTEGER NOT NULL DEFAULT 0;
