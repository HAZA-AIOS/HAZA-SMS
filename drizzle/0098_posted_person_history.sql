CREATE TABLE person_historical_records (
 id TEXT PRIMARY KEY NOT NULL,
 organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
 campus_id TEXT NOT NULL REFERENCES campuses(id) ON DELETE RESTRICT,
 student_id TEXT REFERENCES students(id) ON DELETE CASCADE,
 staff_id TEXT REFERENCES staff(id) ON DELETE CASCADE,
 record_type TEXT NOT NULL,
 record_key TEXT NOT NULL,
 data_json TEXT NOT NULL,
 migration_batch_id TEXT NOT NULL REFERENCES migration_batches(id) ON DELETE RESTRICT,
 posted_by TEXT NOT NULL REFERENCES users(id),
 posted_at INTEGER NOT NULL DEFAULT (unixepoch()*1000),
 CHECK ((student_id IS NOT NULL AND staff_id IS NULL) OR (staff_id IS NOT NULL AND student_id IS NULL))
);
CREATE UNIQUE INDEX person_history_source_uq ON person_historical_records(organization_id,record_type,record_key);
CREATE INDEX person_history_student_idx ON person_historical_records(organization_id,student_id,record_type);
CREATE INDEX person_history_staff_idx ON person_historical_records(organization_id,staff_id,record_type);
