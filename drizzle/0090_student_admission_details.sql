ALTER TABLE students ADD COLUMN admission_details_json text NOT NULL DEFAULT '{}';
ALTER TABLE guardians ADD COLUMN details_json text NOT NULL DEFAULT '{}';
CREATE INDEX guardians_org_national_id_idx ON guardians(organization_id,national_id);
ALTER TABLE students ADD COLUMN admission_request_id text;
CREATE UNIQUE INDEX students_org_admission_request_uq ON students(organization_id,admission_request_id);
