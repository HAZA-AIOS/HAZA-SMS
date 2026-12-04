CREATE TABLE IF NOT EXISTS report_print_layouts (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  campus_id TEXT NOT NULL DEFAULT '',
  report_key TEXT NOT NULL,
  name TEXT NOT NULL,
  config_json TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1,
  is_default INTEGER NOT NULL DEFAULT 0,
  archived_at INTEGER,
  updated_by TEXT NOT NULL,
  updated_at INTEGER NOT NULL DEFAULT (unixepoch()*1000)
);
CREATE UNIQUE INDEX IF NOT EXISTS report_print_layout_default
  ON report_print_layouts(organization_id,campus_id,report_key)
  WHERE is_default=1 AND archived_at IS NULL;
