CREATE TABLE operational_cleanup_authorizations (
 organization_id text PRIMARY KEY NOT NULL REFERENCES organizations(id) ON DELETE cascade,
 actor_membership_id text NOT NULL REFERENCES organization_memberships(id) ON DELETE restrict,
 backup_id text NOT NULL REFERENCES backup_runs(id) ON DELETE restrict,
 expires_at integer NOT NULL
);
DROP TRIGGER lms_question_version_no_delete;
CREATE TRIGGER lms_question_version_no_delete BEFORE DELETE ON lms_question_versions
WHEN NOT EXISTS (SELECT 1 FROM operational_cleanup_authorizations a JOIN organization_memberships m ON m.id=a.actor_membership_id JOIN membership_roles mr ON mr.membership_id=m.id JOIN roles r ON r.id=mr.role_id JOIN backup_runs b ON b.id=a.backup_id WHERE a.organization_id=OLD.organization_id AND m.organization_id=a.organization_id AND r.organization_id=a.organization_id AND r.key='super_administrator' AND b.organization_id=a.organization_id AND b.status='completed' AND b.created_at>=unixepoch()*1000-86400000 AND a.expires_at>unixepoch()*1000)
BEGIN SELECT RAISE(ABORT,'question_version_immutable'); END;
DROP TRIGGER lms_assessment_version_no_delete;
CREATE TRIGGER lms_assessment_version_no_delete BEFORE DELETE ON lms_assessment_versions
WHEN NOT EXISTS (SELECT 1 FROM operational_cleanup_authorizations a JOIN organization_memberships m ON m.id=a.actor_membership_id JOIN membership_roles mr ON mr.membership_id=m.id JOIN roles r ON r.id=mr.role_id JOIN backup_runs b ON b.id=a.backup_id WHERE a.organization_id=OLD.organization_id AND m.organization_id=a.organization_id AND r.organization_id=a.organization_id AND r.key='super_administrator' AND b.organization_id=a.organization_id AND b.status='completed' AND b.created_at>=unixepoch()*1000-86400000 AND a.expires_at>unixepoch()*1000)
BEGIN SELECT RAISE(ABORT,'assessment_version_immutable'); END;
DROP TRIGGER lms_mastery_mapping_immutable_delete;
CREATE TRIGGER lms_mastery_mapping_immutable_delete BEFORE DELETE ON lms_mastery_pathway_assessments
WHEN NOT EXISTS (SELECT 1 FROM operational_cleanup_authorizations a JOIN organization_memberships m ON m.id=a.actor_membership_id JOIN membership_roles mr ON mr.membership_id=m.id JOIN roles r ON r.id=mr.role_id JOIN backup_runs b ON b.id=a.backup_id WHERE a.organization_id=OLD.organization_id AND m.organization_id=a.organization_id AND r.organization_id=a.organization_id AND r.key='super_administrator' AND b.organization_id=a.organization_id AND b.status='completed' AND b.created_at>=unixepoch()*1000-86400000 AND a.expires_at>unixepoch()*1000)
BEGIN SELECT RAISE(ABORT,'mastery_mapping_immutable'); END;
