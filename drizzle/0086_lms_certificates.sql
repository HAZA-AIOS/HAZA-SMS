CREATE TABLE lms_certificates (
 id text PRIMARY KEY NOT NULL,
 organization_id text NOT NULL REFERENCES organizations(id) ON DELETE restrict,
 pathway_id text NOT NULL REFERENCES lms_mastery_pathways(id) ON DELETE restrict,
 student_id text NOT NULL REFERENCES students(id) ON DELETE restrict,
 reference text NOT NULL UNIQUE,
 snapshot_json text NOT NULL,
 issued_by text REFERENCES users(id) ON DELETE set null,
 issued_at integer NOT NULL,
 revoked_at integer,
 revoked_by text REFERENCES users(id) ON DELETE set null,
 revocation_reason text,
 UNIQUE(organization_id,pathway_id,student_id)
);
CREATE TABLE lms_certificate_events (
 id text PRIMARY KEY NOT NULL,
 organization_id text NOT NULL REFERENCES organizations(id) ON DELETE restrict,
 certificate_id text NOT NULL REFERENCES lms_certificates(id) ON DELETE restrict,
 action text NOT NULL CHECK(action IN ('issued','revoked')),
 actor_user_id text REFERENCES users(id) ON DELETE set null,
 reason text,
 created_at integer NOT NULL
);
CREATE INDEX lms_certificates_learner_idx ON lms_certificates(organization_id,student_id);
CREATE INDEX lms_certificate_events_idx ON lms_certificate_events(organization_id,certificate_id,created_at);
CREATE TRIGGER lms_certificate_snapshot_immutable BEFORE UPDATE ON lms_certificates
WHEN NEW.snapshot_json!=OLD.snapshot_json OR NEW.reference!=OLD.reference OR NEW.organization_id!=OLD.organization_id OR NEW.pathway_id!=OLD.pathway_id OR NEW.student_id!=OLD.student_id OR NEW.issued_at!=OLD.issued_at
BEGIN SELECT RAISE(ABORT,'Certificate identity and snapshot are immutable'); END;
