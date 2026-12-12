-- Every file in the uploads bucket (worker/uploads.ts), so the daily sweep (worker/sweep-uploads.ts) can delete the ones
-- no text uses. last_seen is when it was uploaded, then the last time the sweep found it in a saved text. Uploads from
-- before this table have no row and are never swept.
CREATE TABLE uploads (
  id TEXT PRIMARY KEY,
  uploaded_by TEXT NOT NULL,
  uploaded_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  last_seen TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
