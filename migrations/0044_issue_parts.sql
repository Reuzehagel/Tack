-- The version of each part of the issue list (worker/issue-parts.ts): 100 issues by number. Every write that changes what
-- GET /api/issues says of a part's issues gives the part a new random version, in the same transaction, so a part a tab
-- already holds is answered without reading its issues. Random, not counted: a database restored or imported never gives
-- two different contents one version.
CREATE TABLE issue_parts (
  id INTEGER PRIMARY KEY,
  version TEXT NOT NULL DEFAULT (lower(hex(randomblob(6))))
);

-- Three triggers, part_<table>_insert, _update and _delete, on each table that answer reads for an issue;
-- worker/issue-part-triggers.test.ts holds them to it. An upsert, not INSERT OR REPLACE: a trigger's OR REPLACE gives way
-- to the OR IGNORE of the statement that fired it.
CREATE TRIGGER part_issues_insert AFTER INSERT ON issues BEGIN
  INSERT INTO issue_parts (id) VALUES (NEW.number / 100) ON CONFLICT (id) DO UPDATE SET version = excluded.version;
END;
CREATE TRIGGER part_issues_update AFTER UPDATE ON issues BEGIN
  INSERT INTO issue_parts (id) VALUES (OLD.number / 100), (NEW.number / 100) ON CONFLICT (id) DO UPDATE SET version = excluded.version;
END;
CREATE TRIGGER part_issues_delete AFTER DELETE ON issues BEGIN
  INSERT INTO issue_parts (id) VALUES (OLD.number / 100) ON CONFLICT (id) DO UPDATE SET version = excluded.version;
END;

CREATE TRIGGER part_issue_labels_insert AFTER INSERT ON issue_labels BEGIN
  INSERT INTO issue_parts (id) VALUES (NEW.issue_number / 100) ON CONFLICT (id) DO UPDATE SET version = excluded.version;
END;
CREATE TRIGGER part_issue_labels_update AFTER UPDATE ON issue_labels BEGIN
  INSERT INTO issue_parts (id) VALUES (OLD.issue_number / 100), (NEW.issue_number / 100) ON CONFLICT (id) DO UPDATE SET version = excluded.version;
END;
CREATE TRIGGER part_issue_labels_delete AFTER DELETE ON issue_labels BEGIN
  INSERT INTO issue_parts (id) VALUES (OLD.issue_number / 100) ON CONFLICT (id) DO UPDATE SET version = excluded.version;
END;

CREATE TRIGGER part_issue_documents_insert AFTER INSERT ON issue_documents BEGIN
  INSERT INTO issue_parts (id) VALUES (NEW.issue_number / 100) ON CONFLICT (id) DO UPDATE SET version = excluded.version;
END;
CREATE TRIGGER part_issue_documents_update AFTER UPDATE ON issue_documents BEGIN
  INSERT INTO issue_parts (id) VALUES (OLD.issue_number / 100), (NEW.issue_number / 100) ON CONFLICT (id) DO UPDATE SET version = excluded.version;
END;
CREATE TRIGGER part_issue_documents_delete AFTER DELETE ON issue_documents BEGIN
  INSERT INTO issue_parts (id) VALUES (OLD.issue_number / 100) ON CONFLICT (id) DO UPDATE SET version = excluded.version;
END;

CREATE TRIGGER part_issue_relations_insert AFTER INSERT ON issue_relations BEGIN
  INSERT INTO issue_parts (id) VALUES (NEW.issue_number / 100), (NEW.related_number / 100) ON CONFLICT (id) DO UPDATE SET version = excluded.version;
END;
CREATE TRIGGER part_issue_relations_update AFTER UPDATE ON issue_relations BEGIN
  INSERT INTO issue_parts (id) VALUES (OLD.issue_number / 100), (OLD.related_number / 100), (NEW.issue_number / 100), (NEW.related_number / 100) ON CONFLICT (id) DO UPDATE SET version = excluded.version;
END;
CREATE TRIGGER part_issue_relations_delete AFTER DELETE ON issue_relations BEGIN
  INSERT INTO issue_parts (id) VALUES (OLD.issue_number / 100), (OLD.related_number / 100) ON CONFLICT (id) DO UPDATE SET version = excluded.version;
END;

CREATE TRIGGER part_issue_former_keys_insert AFTER INSERT ON issue_former_keys BEGIN
  INSERT INTO issue_parts (id) VALUES (NEW.issue_number / 100) ON CONFLICT (id) DO UPDATE SET version = excluded.version;
END;
CREATE TRIGGER part_issue_former_keys_update AFTER UPDATE ON issue_former_keys BEGIN
  INSERT INTO issue_parts (id) VALUES (OLD.issue_number / 100), (NEW.issue_number / 100) ON CONFLICT (id) DO UPDATE SET version = excluded.version;
END;
CREATE TRIGGER part_issue_former_keys_delete AFTER DELETE ON issue_former_keys BEGIN
  INSERT INTO issue_parts (id) VALUES (OLD.issue_number / 100) ON CONFLICT (id) DO UPDATE SET version = excluded.version;
END;

-- INSERT OR REPLACE takes a key from the issue that had it without firing a DELETE trigger.
CREATE TRIGGER part_issue_former_keys_replace BEFORE INSERT ON issue_former_keys BEGIN
  INSERT INTO issue_parts (id) SELECT issue_number / 100 FROM issue_former_keys WHERE key = NEW.key
    ON CONFLICT (id) DO UPDATE SET version = excluded.version;
END;

-- An issue's key starts with its project's.
CREATE TRIGGER part_projects_insert AFTER INSERT ON projects BEGIN
  INSERT INTO issue_parts (id) SELECT DISTINCT number / 100 FROM issues WHERE project_id = NEW.id
    ON CONFLICT (id) DO UPDATE SET version = excluded.version;
END;
CREATE TRIGGER part_projects_update AFTER UPDATE OF id, key ON projects WHEN NEW.id IS NOT OLD.id OR NEW.key IS NOT OLD.key BEGIN
  INSERT INTO issue_parts (id) SELECT DISTINCT number / 100 FROM issues WHERE project_id = OLD.id
    ON CONFLICT (id) DO UPDATE SET version = excluded.version;
  INSERT INTO issue_parts (id) SELECT DISTINCT number / 100 FROM issues WHERE project_id = NEW.id
    ON CONFLICT (id) DO UPDATE SET version = excluded.version;
END;
CREATE TRIGGER part_projects_delete AFTER DELETE ON projects BEGIN
  INSERT INTO issue_parts (id) SELECT DISTINCT number / 100 FROM issues WHERE project_id = OLD.id
    ON CONFLICT (id) DO UPDATE SET version = excluded.version;
END;

-- heardAt: when the agent an in-progress issue is assigned to last did something on it, or a commit was last pushed for it.
CREATE TRIGGER part_users_insert AFTER INSERT ON users WHEN NEW.is_agent = 1 BEGIN
  INSERT INTO issue_parts (id) SELECT DISTINCT number / 100 FROM issues WHERE assignee_id = NEW.id AND status = 'in-progress'
    ON CONFLICT (id) DO UPDATE SET version = excluded.version;
END;
CREATE TRIGGER part_users_update AFTER UPDATE OF id, is_agent ON users WHEN NEW.id IS NOT OLD.id OR NEW.is_agent IS NOT OLD.is_agent BEGIN
  INSERT INTO issue_parts (id) SELECT DISTINCT number / 100 FROM issues WHERE assignee_id = OLD.id AND status = 'in-progress'
    ON CONFLICT (id) DO UPDATE SET version = excluded.version;
  INSERT INTO issue_parts (id) SELECT DISTINCT number / 100 FROM issues WHERE assignee_id = NEW.id AND status = 'in-progress'
    ON CONFLICT (id) DO UPDATE SET version = excluded.version;
END;
CREATE TRIGGER part_users_delete AFTER DELETE ON users WHEN OLD.is_agent = 1 BEGIN
  INSERT INTO issue_parts (id) SELECT DISTINCT number / 100 FROM issues WHERE assignee_id = OLD.id AND status = 'in-progress'
    ON CONFLICT (id) DO UPDATE SET version = excluded.version;
END;

CREATE TRIGGER part_issue_events_insert AFTER INSERT ON issue_events BEGIN
  INSERT INTO issue_parts (id) SELECT number / 100 FROM issues WHERE number = NEW.issue_number AND assignee_id = NEW.user_id AND status = 'in-progress'
    AND EXISTS (SELECT 1 FROM users WHERE id = NEW.user_id AND is_agent = 1)
    ON CONFLICT (id) DO UPDATE SET version = excluded.version;
END;
CREATE TRIGGER part_issue_events_update AFTER UPDATE OF issue_number, user_id, created_at ON issue_events BEGIN
  INSERT INTO issue_parts (id) SELECT number / 100 FROM issues WHERE number = OLD.issue_number AND assignee_id = OLD.user_id AND status = 'in-progress'
    AND EXISTS (SELECT 1 FROM users WHERE id = OLD.user_id AND is_agent = 1)
    ON CONFLICT (id) DO UPDATE SET version = excluded.version;
  INSERT INTO issue_parts (id) SELECT number / 100 FROM issues WHERE number = NEW.issue_number AND assignee_id = NEW.user_id AND status = 'in-progress'
    AND EXISTS (SELECT 1 FROM users WHERE id = NEW.user_id AND is_agent = 1)
    ON CONFLICT (id) DO UPDATE SET version = excluded.version;
END;
CREATE TRIGGER part_issue_events_delete AFTER DELETE ON issue_events BEGIN
  INSERT INTO issue_parts (id) SELECT number / 100 FROM issues WHERE number = OLD.issue_number AND assignee_id = OLD.user_id AND status = 'in-progress'
    AND EXISTS (SELECT 1 FROM users WHERE id = OLD.user_id AND is_agent = 1)
    ON CONFLICT (id) DO UPDATE SET version = excluded.version;
END;

CREATE TRIGGER part_issue_commits_insert AFTER INSERT ON issue_commits BEGIN
  INSERT INTO issue_parts (id) VALUES (NEW.issue_number / 100) ON CONFLICT (id) DO UPDATE SET version = excluded.version;
END;
CREATE TRIGGER part_issue_commits_update AFTER UPDATE ON issue_commits BEGIN
  INSERT INTO issue_parts (id) VALUES (OLD.issue_number / 100), (NEW.issue_number / 100) ON CONFLICT (id) DO UPDATE SET version = excluded.version;
END;
CREATE TRIGGER part_issue_commits_delete AFTER DELETE ON issue_commits BEGIN
  INSERT INTO issue_parts (id) VALUES (OLD.issue_number / 100) ON CONFLICT (id) DO UPDATE SET version = excluded.version;
END;

CREATE TRIGGER part_commits_insert AFTER INSERT ON commits BEGIN
  INSERT INTO issue_parts (id) SELECT issue_number / 100 FROM issue_commits WHERE repo = NEW.repo AND sha = NEW.sha
    ON CONFLICT (id) DO UPDATE SET version = excluded.version;
END;
CREATE TRIGGER part_commits_update AFTER UPDATE OF repo, sha, pushed_at ON commits BEGIN
  INSERT INTO issue_parts (id) SELECT issue_number / 100 FROM issue_commits WHERE repo = OLD.repo AND sha = OLD.sha
    ON CONFLICT (id) DO UPDATE SET version = excluded.version;
  INSERT INTO issue_parts (id) SELECT issue_number / 100 FROM issue_commits WHERE repo = NEW.repo AND sha = NEW.sha
    ON CONFLICT (id) DO UPDATE SET version = excluded.version;
END;
CREATE TRIGGER part_commits_delete AFTER DELETE ON commits BEGIN
  INSERT INTO issue_parts (id) SELECT issue_number / 100 FROM issue_commits WHERE repo = OLD.repo AND sha = OLD.sha
    ON CONFLICT (id) DO UPDATE SET version = excluded.version;
END;

-- After the triggers, so an issue added while this runs has its part either way.
INSERT INTO issue_parts (id) SELECT DISTINCT number / 100 FROM issues WHERE true ON CONFLICT (id) DO NOTHING;
