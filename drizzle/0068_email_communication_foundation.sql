CREATE TABLE `email_connections` (
  `id` text PRIMARY KEY NOT NULL,
  `organization_id` text NOT NULL REFERENCES `organizations`(`id`) ON DELETE cascade,
  `provider` text DEFAULT 'resend' NOT NULL,
  `sender_name` text NOT NULL,
  `sender_email` text NOT NULL,
  `reply_to_email` text,
  `status` text DEFAULT 'configured' NOT NULL,
  `verified_at` integer,
  `last_checked_at` integer,
  `daily_limit` integer DEFAULT 500 NOT NULL,
  `monthly_limit` integer DEFAULT 3000 NOT NULL,
  `created_by` text NOT NULL REFERENCES `users`(`id`),
  `created_at` integer DEFAULT (unixepoch()*1000) NOT NULL,
  `updated_at` integer DEFAULT (unixepoch()*1000) NOT NULL,
  CONSTRAINT `email_connection_provider_check` CHECK (`provider` IN ('resend')),
  CONSTRAINT `email_connection_status_check` CHECK (`status` IN ('configured','verified','attention','disabled'))
);
CREATE UNIQUE INDEX `email_connections_org_uq` ON `email_connections` (`organization_id`);

CREATE TABLE `email_templates` (
  `id` text PRIMARY KEY NOT NULL,
  `organization_id` text NOT NULL REFERENCES `organizations`(`id`) ON DELETE cascade,
  `template_key` text NOT NULL,
  `purpose` text NOT NULL,
  `category` text DEFAULT 'transactional' NOT NULL,
  `subject_template` text NOT NULL,
  `html_template` text NOT NULL,
  `text_template` text NOT NULL,
  `enabled` integer DEFAULT 1 NOT NULL,
  `created_by` text NOT NULL REFERENCES `users`(`id`),
  `created_at` integer DEFAULT (unixepoch()*1000) NOT NULL,
  `updated_at` integer DEFAULT (unixepoch()*1000) NOT NULL,
  CONSTRAINT `email_template_category_check` CHECK (`category` IN ('transactional','financial','academic','account','announcement'))
);
CREATE UNIQUE INDEX `email_templates_org_key_uq` ON `email_templates` (`organization_id`,`template_key`);

CREATE TABLE `email_recipient_preferences` (
  `id` text PRIMARY KEY NOT NULL,
  `organization_id` text NOT NULL REFERENCES `organizations`(`id`) ON DELETE cascade,
  `subject_type` text NOT NULL,
  `subject_id` text NOT NULL,
  `email` text NOT NULL,
  `status` text DEFAULT 'enabled' NOT NULL,
  `source` text DEFAULT 'profile' NOT NULL,
  `notes` text,
  `recorded_by` text NOT NULL REFERENCES `users`(`id`),
  `created_at` integer DEFAULT (unixepoch()*1000) NOT NULL,
  `updated_at` integer DEFAULT (unixepoch()*1000) NOT NULL,
  CONSTRAINT `email_preference_subject_check` CHECK (`subject_type` IN ('guardian','staff')),
  CONSTRAINT `email_preference_status_check` CHECK (`status` IN ('enabled','disabled','bounced','complained'))
);
CREATE UNIQUE INDEX `email_preferences_org_subject_uq` ON `email_recipient_preferences` (`organization_id`,`subject_type`,`subject_id`);
CREATE INDEX `email_preferences_org_status_idx` ON `email_recipient_preferences` (`organization_id`,`status`);

CREATE TABLE `email_message_logs` (
  `id` text PRIMARY KEY NOT NULL,
  `organization_id` text NOT NULL REFERENCES `organizations`(`id`) ON DELETE cascade,
  `campus_id` text REFERENCES `campuses`(`id`) ON DELETE set null,
  `template_id` text REFERENCES `email_templates`(`id`) ON DELETE set null,
  `recipient_type` text,
  `recipient_id` text,
  `recipient_email` text NOT NULL,
  `subject` text NOT NULL,
  `provider_message_id` text,
  `status` text DEFAULT 'queued' NOT NULL,
  `attempt_count` integer DEFAULT 0 NOT NULL,
  `error_code` text,
  `error_message` text,
  `payload_json` text DEFAULT '{}' NOT NULL,
  `sent_by` text REFERENCES `users`(`id`),
  `sent_at` integer,
  `delivered_at` integer,
  `failed_at` integer,
  `created_at` integer DEFAULT (unixepoch()*1000) NOT NULL,
  `updated_at` integer DEFAULT (unixepoch()*1000) NOT NULL
);
CREATE UNIQUE INDEX `email_message_provider_uq` ON `email_message_logs` (`provider_message_id`) WHERE `provider_message_id` IS NOT NULL;
CREATE INDEX `email_message_org_status_idx` ON `email_message_logs` (`organization_id`,`status`,`created_at`);

INSERT OR IGNORE INTO `permissions` (`id`,`code`,`module`,`action`,`sensitive`) VALUES
('perm-email-manage','email.manage','communications','manage email connection, templates and recipient preferences',1),
('perm-email-send','email.send','communications','send transactional email',1);

INSERT OR IGNORE INTO `role_permissions` (`role_id`,`permission_id`)
SELECT r.id,p.id FROM roles r JOIN permissions p ON p.code IN ('email.manage','email.send')
WHERE r.key IN ('super_administrator','school_administrator','campus_administrator');

PRAGMA optimize;
