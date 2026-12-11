-- Sample data for local dev only: `pnpm db:seed`. Production starts empty.
INSERT INTO labels (name, color) VALUES
  ('Bug', 'red'),
  ('Design', 'orange'),
  ('Feature', 'purple'),
  ('Infra', 'blue');

INSERT INTO issues (number, title, description, status, priority, assignee_id, created_at, updated_at) VALUES
  (1, 'Set up the design system', 'Tokens, primitives, lint rules and the preview page.', 'done', 'high', 'ada', strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-30 days'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-12 days')),
  (2, 'App shell with sidebar and issue list', 'Sidebar navigation, grouped issue list and issue detail on mock data.', 'done', 'high', 'ada', strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-28 days'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-11 days')),
  (3, 'D1 schema and migrations for issues', 'Issues and labels tables, created through cf d1 migrations.', 'in-progress', 'high', 'ada', strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-26 days'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-10 days')),
  (4, 'Issues API on the Worker', 'List, create and update issues under /api.', 'in-progress', 'medium', 'ada', strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-24 days'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-9 days')),
  (5, 'Optimistic updates', 'Changes show at once and roll back if the server rejects them.', 'in-progress', 'medium', 'ada', strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-22 days'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-8 days')),
  (6, 'Board view grouped by status', 'Columns per status, with drag between them.', 'backlog', 'low', NULL, strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-20 days'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-7 days')),
  (7, 'J and K to move through the issue list', '', 'todo', 'medium', 'alan', strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-18 days'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-6 days')),
  (8, 'Search issues from the command palette', 'Match on title and key, open the issue on Enter.', 'backlog', 'medium', NULL, strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-16 days'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-5 days')),
  (9, 'Put the deployed app behind Cloudflare Access', 'Only my email gets in.', 'backlog', 'urgent', 'ada', strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-14 days'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-4 days')),
  (10, 'Input borders are below 3:1 contrast', 'The soft hairline look fails WCAG 1.4.11 for control edges.', 'todo', 'low', 'grace', strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-12 days'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-3 days')),
  (11, 'Edit the title and description in place', '', 'backlog', 'none', NULL, strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-10 days'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-2 days')),
  (12, 'Empty states for filtered lists', '', 'canceled', 'none', NULL, strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-8 days'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-1 days'));

INSERT INTO issue_labels (issue_number, label_name) VALUES
  (1, 'Design'), (2, 'Feature'), (3, 'Infra'), (4, 'Infra'), (5, 'Feature'), (6, 'Feature'), (6, 'Design'),
  (7, 'Feature'), (8, 'Feature'), (9, 'Infra'), (10, 'Bug'), (10, 'Design'), (11, 'Feature'), (12, 'Design');
