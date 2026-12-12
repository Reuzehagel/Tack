-- A picture for each account, as an https URL the person sets on the account page. NULL shows their initials.
-- 0014, not 0013: the projects work claims 0013.
ALTER TABLE users ADD COLUMN avatar_url TEXT;
