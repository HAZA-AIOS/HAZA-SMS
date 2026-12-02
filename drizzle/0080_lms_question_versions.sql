ALTER TABLE lms_questions ADD COLUMN response_spec_json text DEFAULT '{}' NOT NULL;
ALTER TABLE lms_questions ADD COLUMN metadata_json text DEFAULT '{}' NOT NULL;
ALTER TABLE lms_questions ADD COLUMN review_status text DEFAULT 'published' NOT NULL;
ALTER TABLE lms_questions ADD COLUMN version_no integer DEFAULT 1 NOT NULL;
ALTER TABLE lms_questions ADD COLUMN revision_key text;
ALTER TABLE lms_questions ADD COLUMN reviewed_by text REFERENCES users(id) ON DELETE set null;
ALTER TABLE lms_questions ADD COLUMN reviewed_at integer;
UPDATE lms_questions SET review_status='archived' WHERE status='archived';
CREATE TABLE lms_question_versions (
 id text PRIMARY KEY NOT NULL,
 organization_id text NOT NULL REFERENCES organizations(id) ON DELETE restrict,
 question_id text NOT NULL REFERENCES lms_questions(id) ON DELETE restrict,
 version_no integer NOT NULL,
 snapshot_json text NOT NULL,
 created_by text REFERENCES users(id) ON DELETE set null,
 created_at integer DEFAULT (unixepoch()*1000) NOT NULL
);
CREATE UNIQUE INDEX lms_question_version_uq ON lms_question_versions(organization_id,question_id,version_no);
INSERT INTO lms_question_versions(id,organization_id,question_id,version_no,snapshot_json,created_by)
 SELECT 'legacy-'||q.id,q.organization_id,q.id,1,json_object('id',q.id,'question_type',q.question_type,'prompt',q.prompt,'correct_answer',q.correct_answer,'explanation',q.explanation,'points',q.points,'difficulty',q.difficulty,'bloom_level',q.bloom_level,'review_status',q.review_status,'response_spec_json','{}','metadata_json','{}','legacy',json('true'),'options',json((SELECT json_group_array(json_object('id',o.id,'option_text',o.option_text,'is_correct',o.is_correct,'sort_order',o.sort_order)) FROM lms_question_options o WHERE o.question_id=q.id AND o.organization_id=q.organization_id))),q.created_by FROM lms_questions q;
CREATE TRIGGER lms_question_version_no_update BEFORE UPDATE OF snapshot_json,version_no,question_id,organization_id ON lms_question_versions
BEGIN SELECT RAISE(ABORT,'question_version_immutable'); END;
CREATE TRIGGER lms_question_version_no_delete BEFORE DELETE ON lms_question_versions
BEGIN SELECT RAISE(ABORT,'question_version_immutable'); END;
