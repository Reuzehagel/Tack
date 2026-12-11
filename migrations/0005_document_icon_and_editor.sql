-- A document's icon (a name from src/components/documents/document-icons.tsx; NULL is the plain page),
-- its color (NULL is gray), and who saved it last (a users.id, set by the Worker on every change).
ALTER TABLE documents ADD COLUMN icon TEXT;
ALTER TABLE documents ADD COLUMN color TEXT CHECK (color IN ('blue', 'purple', 'green', 'orange', 'red'));
ALTER TABLE documents ADD COLUMN last_edited_by TEXT;
UPDATE documents SET last_edited_by = author_id;
