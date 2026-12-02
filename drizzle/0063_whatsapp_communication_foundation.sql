CREATE TABLE `whatsapp_connections` (
  `id` text PRIMARY KEY NOT NULL,
  `organization_id` text NOT NULL REFERENCES `organizations`(`id`) ON DELETE cascade,
  `business_account_id` text NOT NULL,
  `phone_number_id` text NOT NULL,
  `display_phone_number` text,
  `verified_name` text,
  `quality_rating` text,
  `status` text DEFAULT 'configured' NOT NULL,
  `connected_at` integer,
  `last_checked_at` integer,
  `created_by` text NOT NULL REFERENCES `users`(`id`),
  `created_at` integer DEFAULT (unixepoch()*1000) NOT NULL,
  `updated_at` integer DEFAULT (unixepoch()*1000) NOT NULL,
  CONSTRAINT `whatsapp_connection_status_check` CHECK (`status` IN ('configured','connected','attention','disabled'))
);
CREATE UNIQUE INDEX `whatsapp_connections_org_uq` ON `whatsapp_connections` (`organization_id`);
CREATE UNIQUE INDEX `whatsapp_connections_phone_uq` ON `whatsapp_connections` (`phone_number_id`);

CREATE TABLE `whatsapp_templates` (
  `id` text PRIMARY KEY NOT NULL,
  `organization_id` text NOT NULL REFERENCES `organizations`(`id`) ON DELETE cascade,
  `template_key` text NOT NULL,
  `meta_template_name` text NOT NULL,
  `category` text DEFAULT 'utility' NOT NULL,
  `language_code` text DEFAULT 'en' NOT NULL,
  `body_preview` text NOT NULL,
  `purpose` text NOT NULL,
  `meta_status` text DEFAULT 'draft' NOT NULL,
  `enabled` integer DEFAULT 1 NOT NULL,
  `created_by` text NOT NULL REFERENCES `users`(`id`),
  `created_at` integer DEFAULT (unixepoch()*1000) NOT NULL,
  `updated_at` integer DEFAULT (unixepoch()*1000) NOT NULL,
  CONSTRAINT `whatsapp_template_category_check` CHECK (`category` IN ('utility','authentication','marketing')),
  CONSTRAINT `whatsapp_template_status_check` CHECK (`meta_status` IN ('draft','pending','approved','rejected','paused','disabled'))
);
CREATE UNIQUE INDEX `whatsapp_templates_org_key_uq` ON `whatsapp_templates` (`organization_id`,`template_key`);
CREATE UNIQUE INDEX `whatsapp_templates_org_meta_uq` ON `whatsapp_templates` (`organization_id`,`meta_template_name`,`language_code`);

CREATE TABLE `whatsapp_consents` (
  `id` text PRIMARY KEY NOT NULL,
  `organization_id` text NOT NULL REFERENCES `organizations`(`id`) ON DELETE cascade,
  `subject_type` text NOT NULL,
  `subject_id` text NOT NULL,
  `phone_number` text NOT NULL,
  `status` text DEFAULT 'opted_in' NOT NULL,
  `source` text NOT NULL,
  `purpose_scope` text DEFAULT 'school_operations' NOT NULL,
  `proof_notes` text,
  `consented_at` integer,
  `withdrawn_at` integer,
  `recorded_by` text NOT NULL REFERENCES `users`(`id`),
  `created_at` integer DEFAULT (unixepoch()*1000) NOT NULL,
  `updated_at` integer DEFAULT (unixepoch()*1000) NOT NULL,
  CONSTRAINT `whatsapp_consent_subject_check` CHECK (`subject_type` IN ('guardian','staff')),
  CONSTRAINT `whatsapp_consent_status_check` CHECK (`status` IN ('opted_in','opted_out'))
);
CREATE UNIQUE INDEX `whatsapp_consents_org_subject_uq` ON `whatsapp_consents` (`organization_id`,`subject_type`,`subject_id`);
CREATE INDEX `whatsapp_consents_org_status_idx` ON `whatsapp_consents` (`organization_id`,`status`,`subject_type`);

CREATE TABLE `whatsapp_message_logs` (
  `id` text PRIMARY KEY NOT NULL,
  `organization_id` text NOT NULL REFERENCES `organizations`(`id`) ON DELETE cascade,
  `campus_id` text REFERENCES `campuses`(`id`) ON DELETE set null,
  `direction` text DEFAULT 'outbound' NOT NULL,
  `message_type` text NOT NULL,
  `template_id` text REFERENCES `whatsapp_templates`(`id`) ON DELETE set null,
  `recipient_type` text,
  `recipient_id` text,
  `phone_number` text NOT NULL,
  `meta_message_id` text,
  `status` text DEFAULT 'queued' NOT NULL,
  `error_code` text,
  `error_message` text,
  `payload_json` text DEFAULT '{}' NOT NULL,
  `sent_by` text REFERENCES `users`(`id`),
  `sent_at` integer,
  `delivered_at` integer,
  `read_at` integer,
  `failed_at` integer,
  `created_at` integer DEFAULT (unixepoch()*1000) NOT NULL,
  `updated_at` integer DEFAULT (unixepoch()*1000) NOT NULL,
  CONSTRAINT `whatsapp_message_direction_check` CHECK (`direction` IN ('outbound','inbound'))
);
CREATE UNIQUE INDEX `whatsapp_message_meta_uq` ON `whatsapp_message_logs` (`meta_message_id`) WHERE `meta_message_id` IS NOT NULL;
CREATE INDEX `whatsapp_message_org_status_idx` ON `whatsapp_message_logs` (`organization_id`,`status`,`created_at`);
CREATE INDEX `whatsapp_message_recipient_idx` ON `whatsapp_message_logs` (`organization_id`,`recipient_type`,`recipient_id`,`created_at`);

INSERT OR IGNORE INTO `permissions` (`id`,`code`,`module`,`action`,`sensitive`) VALUES
('perm-whatsapp-manage','whatsapp.manage','communications','manage WhatsApp connection, templates and consent',1),
('perm-whatsapp-send','whatsapp.send','communications','send WhatsApp messages',1);

INSERT OR IGNORE INTO `role_permissions` (`role_id`,`permission_id`)
SELECT r.id,p.id FROM roles r JOIN permissions p ON p.code IN ('whatsapp.manage','whatsapp.send')
WHERE r.key IN ('super_administrator','school_administrator','campus_administrator');

PRAGMA optimize;
