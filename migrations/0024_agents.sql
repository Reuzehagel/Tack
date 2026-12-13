-- Marks agents among the users, so Settings → Agents can list them and keep listing one after its token is revoked.
-- Agents made before this had a token, and only agents have one.
ALTER TABLE users ADD COLUMN is_agent INTEGER NOT NULL DEFAULT 0 CHECK (is_agent IN (0, 1));
UPDATE users SET is_agent = 1 WHERE token_hash IS NOT NULL;
