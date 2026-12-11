-- Documents linked to an issue. No foreign keys, as with issue_events: rebuilding the issues table would cascade
-- into this one. The Worker deletes a document's links with the document.
CREATE TABLE issue_documents (
  issue_number INTEGER NOT NULL,
  document_id INTEGER NOT NULL,
  PRIMARY KEY (issue_number, document_id)
);

CREATE INDEX issue_documents_by_document ON issue_documents (document_id);
