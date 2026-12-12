-- Sub-issues and relations on the sample issues, made by Grace, so each shows in the activity and in its assignee's Inbox.
UPDATE issues SET parent_number = 2 WHERE number IN (7, 8);

INSERT INTO issue_relations (issue_number, related_number, kind) VALUES (3, 4, 'blocks'), (10, 1, 'related');

INSERT INTO issue_events (issue_number, user_id, kind, from_value, to_value, created_at) VALUES
  (7, 'grace', 'parent', NULL, '2', strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-3 hours')),
  (8, 'grace', 'parent', NULL, '2', strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-3 hours')),
  (4, 'grace', 'relation', NULL, '{"type":"blocked-by","number":3}', strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-2 hours')),
  (3, 'grace', 'relation', NULL, '{"type":"blocks","number":4}', strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-2 hours')),
  (10, 'grace', 'relation', NULL, '{"type":"related","number":1}', strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-1 hours')),
  (1, 'grace', 'relation', NULL, '{"type":"related","number":10}', strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-1 hours'));
