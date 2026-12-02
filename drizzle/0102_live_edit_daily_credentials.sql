ALTER TABLE live_sessions ADD COLUMN revision_token TEXT NOT NULL DEFAULT '';
CREATE TABLE live_daily_credentials (
 organization_id TEXT PRIMARY KEY NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
 encrypted_key TEXT NOT NULL, nonce TEXT NOT NULL, key_version INTEGER NOT NULL DEFAULT 1,
 updated_by TEXT NOT NULL REFERENCES users(id), updated_at INTEGER NOT NULL DEFAULT (unixepoch()*1000),
 last_test_at INTEGER, last_test_ok INTEGER
);
CREATE TABLE live_session_revisions (
 id TEXT PRIMARY KEY NOT NULL, organization_id TEXT NOT NULL REFERENCES organizations(id),
 session_id TEXT NOT NULL REFERENCES live_sessions(id), before_json TEXT NOT NULL, after_json TEXT NOT NULL,
 changed_by TEXT NOT NULL REFERENCES users(id), changed_at INTEGER NOT NULL DEFAULT (unixepoch()*1000)
);
CREATE INDEX live_session_revisions_scope ON live_session_revisions(organization_id,session_id,changed_at);
