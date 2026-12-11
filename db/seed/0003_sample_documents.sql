-- Sample documents for local dev only.
INSERT INTO documents (id, title, content, author_id, created_at, updated_at) VALUES
  (1, 'Roadmap', '## Now

- D1 backend and sign-in
- Editing issues in place

## Next

- [ ] Deploy behind Cloudflare Access
- [ ] Board view', 'ada', strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-12 days'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-2 days')),
  (2, 'How we write issues', 'A title says what changes, not what is wrong. Put the **why** in the description.', 'grace', strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-20 days'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-6 days'));
