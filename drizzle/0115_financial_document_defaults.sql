CREATE TABLE IF NOT EXISTS financial_document_defaults (
  organization_id TEXT NOT NULL,
  campus_id TEXT NOT NULL DEFAULT '',
  document_kind TEXT NOT NULL,
  template_id TEXT NOT NULL,
  updated_by TEXT NOT NULL,
  updated_at INTEGER NOT NULL DEFAULT (unixepoch()*1000),
  PRIMARY KEY(organization_id,campus_id,document_kind)
);
