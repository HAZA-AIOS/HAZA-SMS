CREATE TABLE lms_mastery_finalizations (
  organization_id text NOT NULL REFERENCES organizations(id) ON DELETE restrict,
  attempt_id text NOT NULL REFERENCES lms_assessment_attempts(id) ON DELETE restrict,
  attempt_version integer NOT NULL,
  finalized_by text REFERENCES users(id) ON DELETE set null,
  finalized_at integer NOT NULL,
  PRIMARY KEY (organization_id, attempt_id, attempt_version)
);
CREATE INDEX lms_mastery_finalizations_attempt_idx ON lms_mastery_finalizations(organization_id, attempt_id);
CREATE TABLE lms_mastery_voids (
 organization_id text NOT NULL REFERENCES organizations(id) ON DELETE restrict,
 attempt_id text NOT NULL REFERENCES lms_assessment_attempts(id) ON DELETE restrict,
 reason text NOT NULL,
 voided_by text REFERENCES users(id) ON DELETE set null,
 voided_at integer NOT NULL,
 PRIMARY KEY (organization_id,attempt_id)
);
CREATE TABLE lms_mastery_pathways (
  id text PRIMARY KEY NOT NULL,
  organization_id text NOT NULL REFERENCES organizations(id) ON DELETE restrict,
  campus_id text NOT NULL REFERENCES campuses(id) ON DELETE restrict,
  academic_year_id text NOT NULL REFERENCES academic_years(id) ON DELETE restrict,
  class_id text NOT NULL REFERENCES classes(id) ON DELETE restrict,
  subject_id text NOT NULL REFERENCES subjects(id) ON DELETE restrict,
  policy_json text NOT NULL,
  state_version integer NOT NULL DEFAULT 0,
  retired_at integer,
  created_by text REFERENCES users(id) ON DELETE set null,
  created_at integer NOT NULL
);
CREATE UNIQUE INDEX lms_mastery_pathway_scope_uq ON lms_mastery_pathways(organization_id,campus_id,academic_year_id,class_id,subject_id) WHERE retired_at IS NULL;
CREATE TABLE lms_mastery_pathway_assessments (
  organization_id text NOT NULL REFERENCES organizations(id) ON DELETE restrict,
  pathway_id text NOT NULL REFERENCES lms_mastery_pathways(id) ON DELETE restrict,
  assessment_id text NOT NULL REFERENCES lms_assessments(id) ON DELETE restrict,
  level integer NOT NULL CHECK (level BETWEEN 1 AND 5),
  published_version integer NOT NULL,
  PRIMARY KEY (organization_id, pathway_id, level),
  UNIQUE (organization_id, assessment_id)
);
CREATE TRIGGER lms_mastery_attempt_insert AFTER INSERT ON lms_assessment_attempts BEGIN
 UPDATE lms_mastery_pathways SET state_version=state_version+1 WHERE organization_id=NEW.organization_id AND id IN (SELECT pathway_id FROM lms_mastery_pathway_assessments WHERE organization_id=NEW.organization_id AND assessment_id=NEW.assessment_id);
END;
CREATE TRIGGER lms_mastery_attempt_update AFTER UPDATE ON lms_assessment_attempts BEGIN
 UPDATE lms_mastery_pathways SET state_version=state_version+1 WHERE organization_id=NEW.organization_id AND id IN (SELECT pathway_id FROM lms_mastery_pathway_assessments WHERE organization_id=NEW.organization_id AND assessment_id=NEW.assessment_id);
END;
CREATE TRIGGER lms_mastery_attempt_delete AFTER DELETE ON lms_assessment_attempts BEGIN
 UPDATE lms_mastery_pathways SET state_version=state_version+1 WHERE organization_id=OLD.organization_id AND id IN (SELECT pathway_id FROM lms_mastery_pathway_assessments WHERE organization_id=OLD.organization_id AND assessment_id=OLD.assessment_id);
END;
CREATE TRIGGER lms_mastery_result_finalize AFTER INSERT ON lms_mastery_finalizations BEGIN
 UPDATE lms_mastery_pathways SET state_version=state_version+1 WHERE organization_id=NEW.organization_id AND id IN (SELECT m.pathway_id FROM lms_mastery_pathway_assessments m JOIN lms_assessment_attempts a ON a.organization_id=m.organization_id AND a.assessment_id=m.assessment_id WHERE a.organization_id=NEW.organization_id AND a.id=NEW.attempt_id);
END;
CREATE TRIGGER lms_mastery_result_void AFTER INSERT ON lms_mastery_voids BEGIN
 UPDATE lms_mastery_pathways SET state_version=state_version+1 WHERE organization_id=NEW.organization_id AND id IN (SELECT m.pathway_id FROM lms_mastery_pathway_assessments m JOIN lms_assessment_attempts a ON a.organization_id=m.organization_id AND a.assessment_id=m.assessment_id WHERE a.organization_id=NEW.organization_id AND a.id=NEW.attempt_id);
END;
CREATE TRIGGER lms_mastery_assessment_update AFTER UPDATE ON lms_assessments BEGIN
 UPDATE lms_mastery_pathways SET state_version=state_version+1 WHERE organization_id=NEW.organization_id AND id IN (SELECT pathway_id FROM lms_mastery_pathway_assessments WHERE organization_id=NEW.organization_id AND assessment_id=NEW.id);
END;
CREATE TRIGGER lms_mastery_mapping_immutable_update BEFORE UPDATE ON lms_mastery_pathway_assessments BEGIN SELECT RAISE(ABORT,'mastery_mapping_immutable'); END;
CREATE TRIGGER lms_mastery_mapping_immutable_delete BEFORE DELETE ON lms_mastery_pathway_assessments BEGIN SELECT RAISE(ABORT,'mastery_mapping_immutable'); END;
CREATE TRIGGER lms_mastery_policy_immutable BEFORE UPDATE OF policy_json,campus_id,academic_year_id,class_id,subject_id ON lms_mastery_pathways BEGIN SELECT RAISE(ABORT,'mastery_policy_immutable'); END;
