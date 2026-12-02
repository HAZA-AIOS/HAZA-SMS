CREATE TABLE `whatsapp_academic_queue` (
 `id` text PRIMARY KEY NOT NULL,
 `organization_id` text NOT NULL REFERENCES organizations(id) ON DELETE cascade,
 `campus_id` text NOT NULL REFERENCES campuses(id) ON DELETE cascade,
 `event_code` text NOT NULL CHECK (`event_code` IN ('homework_published','assignment_published','result_published','attendance_alert')),
 `student_id` text NOT NULL REFERENCES students(id) ON DELETE cascade,
 `guardian_id` text REFERENCES guardians(id) ON DELETE set null,
 `source_type` text NOT NULL,
 `source_id` text NOT NULL,
 `template_id` text REFERENCES whatsapp_templates(id) ON DELETE set null,
 `consent_id` text REFERENCES whatsapp_consents(id) ON DELETE set null,
 `phone_number` text,
 `subject` text NOT NULL,
 `event_date` text,
 `detail` text,
 `document_path` text,
 `status` text DEFAULT 'blocked' NOT NULL CHECK (`status` IN ('ready','blocked','sent','failed','cancelled')),
 `block_reason` text,
 `attempt_count` integer DEFAULT 0 NOT NULL,
 `last_attempt_at` integer,
 `message_log_id` text REFERENCES whatsapp_message_logs(id) ON DELETE set null,
 `created_by` text NOT NULL REFERENCES users(id),
 `created_at` integer DEFAULT (unixepoch()*1000) NOT NULL,
 `updated_at` integer DEFAULT (unixepoch()*1000) NOT NULL
);
CREATE UNIQUE INDEX `whatsapp_academic_queue_dedupe_uq` ON `whatsapp_academic_queue` (`organization_id`,`event_code`,`source_id`,`student_id`);
CREATE INDEX `whatsapp_academic_queue_status_idx` ON `whatsapp_academic_queue` (`organization_id`,`campus_id`,`status`,`created_at`);
PRAGMA optimize;
