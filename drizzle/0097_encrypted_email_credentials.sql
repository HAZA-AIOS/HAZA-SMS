CREATE TABLE email_provider_credentials (
 organization_id text PRIMARY KEY NOT NULL REFERENCES organizations(id) ON DELETE cascade,
 provider text NOT NULL DEFAULT 'resend' CHECK(provider='resend'),
 encrypted_key text NOT NULL,
 nonce text NOT NULL,
 key_version integer NOT NULL DEFAULT 1 CHECK(key_version=1),
 updated_by text NOT NULL REFERENCES users(id),
 updated_at integer NOT NULL DEFAULT (unixepoch()*1000)
);
