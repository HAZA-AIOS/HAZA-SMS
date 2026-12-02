-- Additive attempt foundations. NULL snapshots identify historical/legacy attempts.
ALTER TABLE lms_assessment_attempts ADD COLUMN snapshot_json text;
ALTER TABLE lms_assessment_attempts ADD COLUMN deadline_at integer;
ALTER TABLE lms_assessment_attempts ADD COLUMN submission_key text;
ALTER TABLE lms_assessment_attempts ADD COLUMN state_version integer DEFAULT 0 NOT NULL;
CREATE INDEX lms_attempt_active_scope_idx ON lms_assessment_attempts(organization_id,assessment_id,student_id,status);
CREATE TRIGGER lms_attempt_snapshot_immutable
BEFORE UPDATE OF snapshot_json ON lms_assessment_attempts
WHEN OLD.snapshot_json IS NOT NULL AND NEW.snapshot_json IS NOT OLD.snapshot_json
BEGIN SELECT RAISE(ABORT, 'assessment_snapshot_immutable'); END;
