-- Additive: preserve every existing plan, relationship and schedule.
-- academic_year_id remains the original provenance year for legacy compatibility.
-- is_reusable=1 removes that year's applicability restriction; it is not a delivery plan.
ALTER TABLE lms_units ADD COLUMN is_reusable integer NOT NULL DEFAULT 0 CHECK(is_reusable IN (0,1));
ALTER TABLE lms_units ADD COLUMN recurring_term text;
CREATE UNIQUE INDEX lms_reusable_scope_code_uq ON lms_units(organization_id,campus_id,class_id,coalesce(section_id,''),subject_id,code) WHERE is_reusable=1;
ALTER TABLE lms_units ADD COLUMN source_unit_id text REFERENCES lms_units(id) ON DELETE set null;
CREATE UNIQUE INDEX lms_session_source_uq ON lms_units(organization_id,source_unit_id,academic_year_id) WHERE source_unit_id IS NOT NULL;
-- Reusable originals and their session copies may share a code.
DROP INDEX lms_unit_scope_code_uq;
CREATE UNIQUE INDEX lms_unit_scope_code_uq ON lms_units(organization_id,academic_year_id,campus_id,class_id,section_id,subject_id,code,is_reusable);
