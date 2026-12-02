ALTER TABLE organization_settings ADD COLUMN institution_details_json text NOT NULL DEFAULT '{}';
ALTER TABLE campus_settings ADD COLUMN institution_details_json text NOT NULL DEFAULT '{}';
ALTER TABLE campus_settings ADD COLUMN student_number_pattern text;
