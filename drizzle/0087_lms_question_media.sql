CREATE TABLE lms_question_media (
 id text PRIMARY KEY NOT NULL,
 organization_id text NOT NULL REFERENCES organizations(id) ON DELETE restrict,
 bank_id text NOT NULL REFERENCES lms_question_banks(id) ON DELETE restrict,
 r2_key text NOT NULL UNIQUE,
 kind text NOT NULL CHECK(kind IN ('image','audio')),
 content_type text NOT NULL,
 size_bytes integer NOT NULL CHECK(size_bytes>0 AND size_bytes<=10485760),
 original_name text NOT NULL,
 description text NOT NULL,
 created_by text REFERENCES users(id) ON DELETE set null,
 created_at integer NOT NULL
);
CREATE INDEX lms_question_media_bank_idx ON lms_question_media(organization_id,bank_id);
CREATE TRIGGER lms_question_media_immutable BEFORE UPDATE ON lms_question_media
BEGIN SELECT RAISE(ABORT,'Question media are immutable'); END;
