-- When an issue was last moved to done or canceled, null while it's open; the list's "past week" of completed issues reads it.
ALTER TABLE issues ADD COLUMN completed_at TEXT;

-- Finished issues take their last move to done or canceled from the activity, else their last update.
UPDATE issues SET completed_at = coalesce(
  (SELECT max(created_at) FROM issue_events
   WHERE issue_number = issues.number AND ((kind = 'status' AND to_value IN ('done', 'canceled')) OR kind = 'pr-merged')),
  updated_at
) WHERE status IN ('done', 'canceled');

-- Triggers keep it, so every route that sets a status (the issue PATCH, the GitHub webhook) stays right.
-- done to canceled and back keeps the first time it was finished.
CREATE TRIGGER complete_new_issue AFTER INSERT ON issues WHEN NEW.status IN ('done', 'canceled')
BEGIN
  UPDATE issues SET completed_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE number = NEW.number;
END;

CREATE TRIGGER complete_issue AFTER UPDATE OF status ON issues
  WHEN (NEW.status IN ('done', 'canceled')) IS NOT (OLD.status IN ('done', 'canceled'))
BEGIN
  UPDATE issues SET completed_at = CASE WHEN NEW.status IN ('done', 'canceled') THEN strftime('%Y-%m-%dT%H:%M:%fZ', 'now') END
  WHERE number = NEW.number;
END;
