CREATE TABLE lms_badge_awards (
 id text PRIMARY KEY NOT NULL,
 organization_id text NOT NULL REFERENCES organizations(id) ON DELETE restrict,
 pathway_id text NOT NULL REFERENCES lms_mastery_pathways(id) ON DELETE restrict,
 student_id text NOT NULL REFERENCES students(id) ON DELETE restrict,
 badge_key text NOT NULL,
 level integer NOT NULL CHECK(level BETWEEN 1 AND 6),
 policy_version integer NOT NULL,
 evidence_json text NOT NULL,
 status text NOT NULL CHECK(status IN ('active','ineligible','revoked')),
 first_earned_at integer NOT NULL,
 updated_at integer NOT NULL,
 revoked_by text REFERENCES users(id) ON DELETE set null,
 revocation_reason text,
 UNIQUE(organization_id,pathway_id,student_id,badge_key)
);
CREATE INDEX lms_badges_student_idx ON lms_badge_awards(organization_id,student_id,pathway_id);
CREATE TABLE lms_badge_events (
 id text PRIMARY KEY NOT NULL,
 organization_id text NOT NULL REFERENCES organizations(id) ON DELETE restrict,
 award_id text NOT NULL REFERENCES lms_badge_awards(id) ON DELETE restrict,
 action text NOT NULL CHECK(action IN ('earned','restored','ineligible','revoked')),
 actor_user_id text REFERENCES users(id) ON DELETE set null,
 evidence_json text NOT NULL,
 reason text,
 created_at integer NOT NULL
);
CREATE INDEX lms_badge_events_award_idx ON lms_badge_events(organization_id,award_id,created_at);
CREATE TRIGGER lms_badge_response_update AFTER UPDATE ON lms_assessment_responses BEGIN
 UPDATE lms_mastery_pathways SET state_version=state_version+1 WHERE organization_id=NEW.organization_id AND id IN (SELECT m.pathway_id FROM lms_mastery_pathway_assessments m JOIN lms_assessment_attempts a ON a.assessment_id=m.assessment_id AND a.organization_id=m.organization_id WHERE a.id=NEW.attempt_id AND a.organization_id=NEW.organization_id);
END;
CREATE TRIGGER lms_badge_response_delete AFTER DELETE ON lms_assessment_responses BEGIN
 UPDATE lms_mastery_pathways SET state_version=state_version+1 WHERE organization_id=OLD.organization_id AND id IN (SELECT m.pathway_id FROM lms_mastery_pathway_assessments m JOIN lms_assessment_attempts a ON a.assessment_id=m.assessment_id AND a.organization_id=m.organization_id WHERE a.id=OLD.attempt_id AND a.organization_id=OLD.organization_id);
END;
