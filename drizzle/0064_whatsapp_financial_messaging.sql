CREATE TABLE `whatsapp_financial_rules` (
  `id` text PRIMARY KEY NOT NULL,
  `organization_id` text NOT NULL REFERENCES `organizations`(`id`) ON DELETE cascade,
  `campus_id` text REFERENCES `campuses`(`id`) ON DELETE cascade,
  `event_code` text NOT NULL,
  `template_key` text NOT NULL,
  `enabled` integer DEFAULT 1 NOT NULL,
  `auto_queue` integer DEFAULT 0 NOT NULL,
  `days_offset` integer DEFAULT 0 NOT NULL,
  `created_by` text NOT NULL REFERENCES `users`(`id`),
  `created_at` integer DEFAULT (unixepoch()*1000) NOT NULL,
  `updated_at` integer DEFAULT (unixepoch()*1000) NOT NULL,
  CONSTRAINT `whatsapp_financial_rule_event_check` CHECK (`event_code` IN ('fee_voucher','payment_receipt','fee_due_reminder','fee_overdue_reminder'))
);
CREATE UNIQUE INDEX `whatsapp_financial_rules_scope_uq` ON `whatsapp_financial_rules` (`organization_id`,`campus_id`,`event_code`);

CREATE TABLE `whatsapp_financial_queue` (
  `id` text PRIMARY KEY NOT NULL,
  `organization_id` text NOT NULL REFERENCES `organizations`(`id`) ON DELETE cascade,
  `campus_id` text NOT NULL REFERENCES `campuses`(`id`) ON DELETE cascade,
  `event_code` text NOT NULL,
  `student_id` text NOT NULL REFERENCES `students`(`id`) ON DELETE cascade,
  `guardian_id` text REFERENCES `guardians`(`id`) ON DELETE set null,
  `invoice_id` text REFERENCES `fee_invoices`(`id`) ON DELETE cascade,
  `payment_id` text REFERENCES `fee_payments`(`id`) ON DELETE cascade,
  `template_id` text REFERENCES `whatsapp_templates`(`id`) ON DELETE set null,
  `consent_id` text REFERENCES `whatsapp_consents`(`id`) ON DELETE set null,
  `phone_number` text,
  `amount` integer DEFAULT 0 NOT NULL,
  `due_on` text,
  `reference_number` text NOT NULL,
  `document_path` text,
  `status` text DEFAULT 'blocked' NOT NULL,
  `block_reason` text,
  `scheduled_at` integer DEFAULT (unixepoch()*1000) NOT NULL,
  `attempt_count` integer DEFAULT 0 NOT NULL,
  `last_attempt_at` integer,
  `message_log_id` text REFERENCES `whatsapp_message_logs`(`id`) ON DELETE set null,
  `created_by` text NOT NULL REFERENCES `users`(`id`),
  `created_at` integer DEFAULT (unixepoch()*1000) NOT NULL,
  `updated_at` integer DEFAULT (unixepoch()*1000) NOT NULL,
  CONSTRAINT `whatsapp_financial_queue_status_check` CHECK (`status` IN ('ready','blocked','sent','failed','cancelled'))
);
CREATE UNIQUE INDEX `whatsapp_financial_queue_dedupe_uq` ON `whatsapp_financial_queue` (`organization_id`,`event_code`,`reference_number`);
CREATE INDEX `whatsapp_financial_queue_status_idx` ON `whatsapp_financial_queue` (`organization_id`,`campus_id`,`status`,`scheduled_at`);

PRAGMA optimize;
