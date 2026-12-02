CREATE TABLE live_class_settings (
 organization_id TEXT PRIMARY KEY NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
 settings_json TEXT NOT NULL,
 updated_by TEXT NOT NULL REFERENCES users(id),
 updated_at INTEGER NOT NULL DEFAULT (unixepoch()*1000)
);
