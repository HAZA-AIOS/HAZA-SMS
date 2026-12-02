ALTER TABLE live_sessions ADD COLUMN audience_type TEXT NOT NULL DEFAULT 'class' CHECK(audience_type IN ('class','student'));
ALTER TABLE live_sessions ADD COLUMN student_id TEXT REFERENCES students(id);
ALTER TABLE live_sessions ADD COLUMN subject_scope TEXT NOT NULL DEFAULT 'single' CHECK(subject_scope IN ('single','all'));
CREATE INDEX live_sessions_student_idx ON live_sessions(organization_id,student_id,starts_at);
