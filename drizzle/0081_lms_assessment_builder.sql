ALTER TABLE lms_assessments ADD COLUMN assessment_type text DEFAULT 'topic_quiz' NOT NULL;
ALTER TABLE lms_assessments ADD COLUMN timer_mode text DEFAULT 'assessment' NOT NULL;
ALTER TABLE lms_assessments ADD COLUMN pass_mark real DEFAULT 60 NOT NULL;
ALTER TABLE lms_assessments ADD COLUMN assignment_mode text DEFAULT 'class' NOT NULL;
ALTER TABLE lms_assessments ADD COLUMN selection_mode text DEFAULT 'manual' NOT NULL;
ALTER TABLE lms_assessments ADD COLUMN blueprint_json text DEFAULT '[]' NOT NULL;
ALTER TABLE lms_assessments ADD COLUMN required_topics_json text DEFAULT '[]' NOT NULL;
ALTER TABLE lms_assessments ADD COLUMN term_id text REFERENCES academic_terms(id) ON DELETE set null;
ALTER TABLE lms_assessments ADD COLUMN revision_no integer DEFAULT 1 NOT NULL;
ALTER TABLE lms_assessments ADD COLUMN revision_key text;
ALTER TABLE lms_assessments ADD COLUMN published_version integer;
CREATE TABLE lms_assessment_assignments (
 organization_id text NOT NULL REFERENCES organizations(id) ON DELETE cascade,
 assessment_id text NOT NULL REFERENCES lms_assessments(id) ON DELETE cascade,
 student_id text NOT NULL REFERENCES students(id) ON DELETE restrict,
 created_by text REFERENCES users(id) ON DELETE set null,
 created_at integer DEFAULT (unixepoch()*1000) NOT NULL,
 PRIMARY KEY(assessment_id,student_id)
);
CREATE INDEX lms_assessment_assignment_scope_idx ON lms_assessment_assignments(organization_id,student_id,assessment_id);
CREATE TABLE lms_assessment_versions (
 id text PRIMARY KEY NOT NULL,
 organization_id text NOT NULL REFERENCES organizations(id) ON DELETE restrict,
 assessment_id text NOT NULL REFERENCES lms_assessments(id) ON DELETE restrict,
 version_no integer NOT NULL,
 snapshot_json text NOT NULL,
 created_by text REFERENCES users(id) ON DELETE set null,
 created_at integer DEFAULT (unixepoch()*1000) NOT NULL
);
CREATE UNIQUE INDEX lms_assessment_version_uq ON lms_assessment_versions(organization_id,assessment_id,version_no);
CREATE TRIGGER lms_assessment_version_no_update BEFORE UPDATE OF snapshot_json,version_no,assessment_id,organization_id ON lms_assessment_versions
BEGIN SELECT RAISE(ABORT,'assessment_version_immutable'); END;
CREATE TRIGGER lms_assessment_version_no_delete BEFORE DELETE ON lms_assessment_versions
BEGIN SELECT RAISE(ABORT,'assessment_version_immutable'); END;
