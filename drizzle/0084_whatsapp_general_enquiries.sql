CREATE TABLE whatsapp_enquiry_settings (
 organization_id text PRIMARY KEY NOT NULL REFERENCES organizations(id) ON DELETE restrict,
 enabled integer NOT NULL DEFAULT 0,
 answers_json text NOT NULL DEFAULT '{}',
 version integer NOT NULL DEFAULT 1,
 updated_by text REFERENCES users(id) ON DELETE set null,
 updated_at integer NOT NULL
);
CREATE TABLE whatsapp_enquiry_preferences (
 organization_id text NOT NULL REFERENCES organizations(id) ON DELETE restrict,
 phone_number text NOT NULL,
 paused integer NOT NULL DEFAULT 0,
 updated_at integer NOT NULL,
 PRIMARY KEY(organization_id,phone_number)
);
CREATE TABLE whatsapp_enquiry_replies (
 id text PRIMARY KEY NOT NULL,
 organization_id text NOT NULL REFERENCES organizations(id) ON DELETE restrict,
 inbound_message_id text NOT NULL,
 phone_number text NOT NULL,
 body text NOT NULL,
 status text NOT NULL,
 meta_message_id text,
 error_message text,
 created_at integer NOT NULL,
 updated_at integer NOT NULL,
 UNIQUE(organization_id,inbound_message_id)
);
CREATE INDEX whatsapp_enquiry_reply_rate_idx ON whatsapp_enquiry_replies(organization_id,phone_number,created_at);
