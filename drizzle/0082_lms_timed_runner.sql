ALTER TABLE lms_assessments ADD COLUMN runner_enabled integer DEFAULT 0 NOT NULL;
ALTER TABLE lms_assessments ADD COLUMN timing_json text DEFAULT '{}' NOT NULL;
ALTER TABLE lms_assessment_attempts ADD COLUMN runner_version integer DEFAULT 0 NOT NULL;
CREATE TABLE lms_attempt_questions (
 organization_id text NOT NULL REFERENCES organizations(id) ON DELETE cascade,
 attempt_id text NOT NULL REFERENCES lms_assessment_attempts(id) ON DELETE cascade,
 question_id text NOT NULL REFERENCES lms_questions(id) ON DELETE restrict,
 position integer NOT NULL,
 section_no integer NOT NULL,
 status text DEFAULT 'not_opened' NOT NULL,
 started_at integer,
 deadline_at integer,
 section_deadline_at integer,
 answer_json text,
 answer_version integer DEFAULT 0 NOT NULL,
 saved_at integer,
 finalized_at integer,
 elapsed_ms integer DEFAULT 0 NOT NULL,
 PRIMARY KEY(attempt_id,question_id)
);
CREATE UNIQUE INDEX lms_attempt_question_position_uq ON lms_attempt_questions(attempt_id,position);
CREATE UNIQUE INDEX lms_attempt_one_active_uq ON lms_attempt_questions(attempt_id) WHERE status='active';
CREATE TABLE lms_timing_profiles (
 id text PRIMARY KEY NOT NULL,
 organization_id text NOT NULL REFERENCES organizations(id) ON DELETE cascade,
 grade_level_id text REFERENCES grade_levels(id) ON DELETE restrict,
 subject_id text REFERENCES subjects(id) ON DELETE restrict,
 settings_json text DEFAULT '{}' NOT NULL,
 status text DEFAULT 'active' NOT NULL,
 updated_by text REFERENCES users(id) ON DELETE set null,
 updated_at integer DEFAULT (unixepoch()*1000) NOT NULL
);
CREATE UNIQUE INDEX lms_timing_profile_scope_uq ON lms_timing_profiles(organization_id,coalesce(grade_level_id,''),coalesce(subject_id,''));
CREATE TABLE lms_assessment_accommodations (
 organization_id text NOT NULL REFERENCES organizations(id) ON DELETE cascade,
 assessment_id text NOT NULL REFERENCES lms_assessments(id) ON DELETE cascade,
 student_id text NOT NULL REFERENCES students(id) ON DELETE restrict,
 time_multiplier real DEFAULT 1 NOT NULL,
 untimed integer DEFAULT 0 NOT NULL,
 extra_attempts integer DEFAULT 0 NOT NULL,
 reason text NOT NULL,
 approved_by text REFERENCES users(id) ON DELETE set null,
 updated_at integer DEFAULT (unixepoch()*1000) NOT NULL,
 PRIMARY KEY(assessment_id,student_id)
);
CREATE TABLE lms_attempt_adjustments (
 id text PRIMARY KEY NOT NULL,
 organization_id text NOT NULL REFERENCES organizations(id) ON DELETE restrict,
 attempt_id text NOT NULL REFERENCES lms_assessment_attempts(id) ON DELETE restrict,
 action text NOT NULL,
 reason text NOT NULL,
 actor_user_id text REFERENCES users(id) ON DELETE set null,
 created_at integer DEFAULT (unixepoch()*1000) NOT NULL
);
