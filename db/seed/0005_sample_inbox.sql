-- What Grace and Alan did on Ada's issues, so her Inbox has something in it. Migration 0011's triggers turn each
-- event into a notification: a mention, a reply to her comment, and a change to an issue assigned to her.
INSERT INTO issue_events (issue_number, user_id, kind, body, mentions, created_at) VALUES
  (2, 'ada', 'comment', 'The sidebar folds into a menu below md now. @Alan Turing can you try it on your phone?', '["alan"]', strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-5 hours')),
  (1, 'grace', 'comment', '@Ada Lovelace the dark surfaces are in. Can you check the contrast on the status icons?', '["ada"]', strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-2 hours'));

INSERT INTO issue_events (issue_number, user_id, kind, body, parent_id, created_at)
  SELECT 2, 'alan', 'comment', 'Works on mine. The menu button could be a little bigger.', max(id), strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-4 hours')
  FROM issue_events WHERE issue_number = 2 AND user_id = 'ada' AND kind = 'comment';

INSERT INTO issue_events (issue_number, user_id, kind, from_value, to_value, created_at)
  SELECT number, 'grace', 'priority', priority, 'urgent', strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-30 minutes') FROM issues WHERE number = 3;
UPDATE issues SET priority = 'urgent' WHERE number = 3;
