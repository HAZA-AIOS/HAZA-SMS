ALTER TABLE organization_settings ADD COLUMN student_number_pattern text NOT NULL DEFAULT 'TMS-{seq}';
ALTER TABLE organization_settings ADD COLUMN student_number_digits integer NOT NULL DEFAULT 6;
ALTER TABLE organization_settings ADD COLUMN student_number_next integer NOT NULL DEFAULT 1;
