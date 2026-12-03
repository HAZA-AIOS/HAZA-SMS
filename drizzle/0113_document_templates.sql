CREATE TABLE IF NOT EXISTS document_templates (
 id TEXT PRIMARY KEY NOT NULL, organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
 campus_id TEXT REFERENCES campuses(id) ON DELETE RESTRICT, title TEXT NOT NULL, category TEXT NOT NULL,
 audience TEXT NOT NULL, revision INTEGER NOT NULL DEFAULT 1, config_json TEXT NOT NULL,
 archived_at INTEGER, updated_by TEXT NOT NULL REFERENCES users(id), updated_at INTEGER NOT NULL DEFAULT (unixepoch()*1000)
);
CREATE INDEX IF NOT EXISTS document_templates_scope_idx ON document_templates(organization_id,campus_id,archived_at,title);
CREATE TABLE IF NOT EXISTS document_template_versions (
 template_id TEXT NOT NULL REFERENCES document_templates(id) ON DELETE CASCADE, revision INTEGER NOT NULL,
 organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE, config_json TEXT NOT NULL,
 created_by TEXT NOT NULL REFERENCES users(id), created_at INTEGER NOT NULL DEFAULT (unixepoch()*1000),
 PRIMARY KEY(template_id,revision)
);
CREATE TABLE IF NOT EXISTS issued_documents (
 id TEXT PRIMARY KEY NOT NULL, organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
 campus_id TEXT NOT NULL REFERENCES campuses(id) ON DELETE RESTRICT, serial TEXT NOT NULL,
 template_id TEXT NOT NULL, template_revision INTEGER NOT NULL, title TEXT NOT NULL, category TEXT NOT NULL,
 recipient_type TEXT NOT NULL, recipient_id TEXT, recipient_name TEXT NOT NULL, issue_date TEXT NOT NULL,
 request_key TEXT NOT NULL, request_hash TEXT NOT NULL, recipient_key TEXT NOT NULL,
 html TEXT NOT NULL, snapshot_json TEXT NOT NULL, issued_by TEXT NOT NULL REFERENCES users(id),
 cancelled_at INTEGER, cancelled_by TEXT REFERENCES users(id), cancellation_reason TEXT, created_at INTEGER NOT NULL DEFAULT (unixepoch()*1000),
 UNIQUE(organization_id,serial), UNIQUE(organization_id,request_key,recipient_key)
);
CREATE INDEX IF NOT EXISTS issued_documents_scope_idx ON issued_documents(organization_id,campus_id,created_at);
