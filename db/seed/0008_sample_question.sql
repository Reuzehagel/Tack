-- An open blocking question from Alan to Ada, as `ask` leaves it: a comment that mentions her (so the Inbox triggers tell
-- her) and its questions row. One long option and one short, for checking the Inbox's "Needs your answer" group.
INSERT INTO issue_events (issue_number, user_id, kind, body, mentions, created_at) VALUES
  (5, 'alan', 'comment', '@Ada Lovelace when the server rejects a change, should the issue roll back quietly or say why?', '["ada"]', strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-1 hour'));

INSERT INTO questions (comment_id, issue_number, asked_by, asked_of, options, blocking)
  SELECT max(id), 5, 'alan', 'ada', json('[
    {"label": "Roll back, then show a toast with the server''s reason and a Retry if it can work", "reason": "People see their change undone and know why, so nobody files a bug for a rejection that was working as intended."},
    {"label": "Roll back quietly", "reason": "Rejections are rare, and the issue going back to what it was says enough."}
  ]'), 1
  FROM issue_events WHERE issue_number = 5 AND user_id = 'alan' AND kind = 'comment';
