-- A short conversation and a few changes on the first sample issues, so the activity feed has something to show.
INSERT INTO issue_events (issue_number, user_id, kind, body, from_value, to_value, created_at) VALUES
  (1, 'grace', 'status', NULL, 'todo', 'in-progress', strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-2 days')),
  (1, 'grace', 'comment', 'Started on the tokens. Light mode first, dark once the surfaces settle.', NULL, NULL, strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-2 days', '+5 minutes')),
  (1, 'alan', 'comment', 'Can we keep the gray ramp neutral? The tinted one fought with the status colors.', NULL, NULL, strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-1 day')),
  (1, 'ada', 'labels', NULL, '[]', '["Design"]', strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-3 hours')),
  (2, 'ada', 'assignee', NULL, NULL, 'alan', strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-1 day')),
  (2, 'alan', 'comment', 'On it.', NULL, NULL, strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-20 hours'));
