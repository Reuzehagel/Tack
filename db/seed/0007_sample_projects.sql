-- A second sample project, so there are two to switch between. Its issues are numbered WEB-1 on by migration 0013's trigger.
INSERT INTO projects (id, name, key) VALUES (2, 'Website', 'WEB');

INSERT INTO issues (number, title, description, status, priority, assignee_id, project_id, created_at, updated_at) VALUES
  (13, 'Pricing page', 'Three plans side by side, with the yearly price first.', 'in-progress', 'high', 'ada', 2, strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-6 days'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-1 days')),
  (14, 'Footer links wrap badly on phones', '', 'todo', 'medium', 'grace', 2, strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-5 days'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-2 days')),
  (15, 'Write the launch post', '', 'backlog', 'low', NULL, 2, strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-4 days'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-4 days'));

INSERT INTO issue_labels (issue_number, label_name) VALUES (13, 'Design'), (14, 'Bug');
