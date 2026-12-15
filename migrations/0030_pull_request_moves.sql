-- Whether a pull request moves the issue it links (TCK-26): 1 when the issue's key is in its title or branch name, or
-- after a closing word in its description ("Fixes TCK-7"); 0 when the description only mentions it. Only a moving link
-- changes the issue's status or marks it Done on a merge. Links made before this column read as moving, as they did.
ALTER TABLE issue_pull_requests ADD COLUMN moves INTEGER NOT NULL DEFAULT 1 CHECK (moves IN (0, 1));
