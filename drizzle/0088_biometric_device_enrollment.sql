ALTER TABLE biometric_devices ADD COLUMN owner_staff_id text REFERENCES staff(id);
ALTER TABLE biometric_devices ADD COLUMN owner_user_id text REFERENCES users(id);
CREATE TABLE biometric_device_invites (
 id text PRIMARY KEY NOT NULL, organization_id text NOT NULL REFERENCES organizations(id),
 campus_id text NOT NULL REFERENCES campuses(id), staff_id text NOT NULL REFERENCES staff(id),
 token_hash text NOT NULL UNIQUE, created_by text NOT NULL REFERENCES users(id),
 expires_at integer NOT NULL, consumed_by text, consumed_device text, claim_id text,
 created_at integer NOT NULL DEFAULT (unixepoch()*1000)
);
