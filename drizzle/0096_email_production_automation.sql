CREATE TABLE email_automation_rules (
 organization_id text NOT NULL REFERENCES organizations(id) ON DELETE cascade,
 event_code text NOT NULL CHECK(event_code IN ('fee_voucher','payslip','assignment')),
 enabled integer NOT NULL DEFAULT 0 CHECK(enabled IN (0,1)),
 timing text NOT NULL DEFAULT 'event' CHECK(timing IN ('event','source_date')),
 enabled_since integer,
 updated_by text REFERENCES users(id),
 updated_at integer NOT NULL DEFAULT (unixepoch()*1000),
 PRIMARY KEY(organization_id,event_code)
);
CREATE TABLE email_automation_events (
 id text PRIMARY KEY NOT NULL,
 organization_id text NOT NULL REFERENCES organizations(id) ON DELETE cascade,
 event_code text NOT NULL,
 source_id text NOT NULL,
 created_at integer NOT NULL DEFAULT (unixepoch()*1000),
 UNIQUE(organization_id,event_code,source_id)
);
CREATE TABLE email_outbox (
 id text PRIMARY KEY NOT NULL,
 organization_id text NOT NULL REFERENCES organizations(id) ON DELETE cascade,
 campus_id text,
 event_code text NOT NULL,
 source_id text NOT NULL,
 recipient_type text NOT NULL,
 recipient_id text NOT NULL,
 recipient_email text NOT NULL,
 subject text NOT NULL,
 html_body text NOT NULL,
 text_body text NOT NULL,
 due_at integer NOT NULL,
 status text NOT NULL DEFAULT 'ready',
 attempts integer NOT NULL DEFAULT 0,
 first_attempt_at integer,
 next_attempt_at integer NOT NULL DEFAULT 0,
 provider_message_id text,
 error_message text,
 created_by text REFERENCES users(id),
 created_at integer NOT NULL DEFAULT (unixepoch()*1000),
 updated_at integer NOT NULL DEFAULT (unixepoch()*1000),
 UNIQUE(organization_id,event_code,source_id,recipient_type,recipient_id)
);
CREATE INDEX email_outbox_due_idx ON email_outbox(organization_id,status,due_at,next_attempt_at);
CREATE UNIQUE INDEX email_outbox_provider_idx ON email_outbox(provider_message_id) WHERE provider_message_id IS NOT NULL;
CREATE TABLE email_dispatch_locks (
 organization_id text PRIMARY KEY REFERENCES organizations(id) ON DELETE cascade,
 token text NOT NULL,
 expires_at integer NOT NULL
);
CREATE TABLE email_webhook_events (
 id text PRIMARY KEY NOT NULL,
 organization_id text NOT NULL REFERENCES organizations(id) ON DELETE cascade,
 event_type text NOT NULL,
 received_at integer NOT NULL DEFAULT (unixepoch()*1000)
);
