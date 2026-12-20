-- Admins (TCK-149): only they invite and delete members, grant the role, make password reset links, manage agents and
-- change the GitHub link (worker/routes/table.ts, adminOnly). The first account is one; every person who could sign in
-- before this was trusted with all of it, so each stays an admin. An agent never is one.
ALTER TABLE users ADD COLUMN is_admin INTEGER NOT NULL DEFAULT 0 CHECK (is_admin IN (0, 1));
UPDATE users SET is_admin = 1 WHERE is_agent = 0 AND password_hash IS NOT NULL;
