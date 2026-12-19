-- Each check's link to its run on GitHub (a check run's html_url, a status's target_url) and a check run's start and
-- finish times, for the issue page's checks list (TCK-69). Null when GitHub sent none, and on rows stored before this.
ALTER TABLE check_runs ADD COLUMN url TEXT;
ALTER TABLE check_runs ADD COLUMN started_at TEXT;
ALTER TABLE check_runs ADD COLUMN completed_at TEXT;
ALTER TABLE commit_statuses ADD COLUMN url TEXT;
