ALTER TABLE `assignments` ADD COLUMN `kind` text NOT NULL DEFAULT 'assignment';
ALTER TABLE `assignments` ADD COLUMN `target_student_id` text REFERENCES `students`(`id`) ON DELETE set null;
ALTER TABLE `assignments` ADD COLUMN `external_url` text;
CREATE INDEX `assignments_org_kind_status_idx` ON `assignments` (`organization_id`,`kind`,`status`,`due_at`);
CREATE INDEX `assignments_student_idx` ON `assignments` (`organization_id`,`target_student_id`,`status`);

CREATE TABLE `assignment_attachments` (
 `id` text PRIMARY KEY NOT NULL,
 `organization_id` text NOT NULL REFERENCES `organizations`(`id`) ON DELETE cascade,
 `assignment_id` text NOT NULL REFERENCES `assignments`(`id`) ON DELETE cascade,
 `asset_id` text NOT NULL REFERENCES `storage_assets`(`id`) ON DELETE cascade,
 `created_at` integer NOT NULL DEFAULT (unixepoch() * 1000)
);
CREATE UNIQUE INDEX `assignment_attachments_asset_uq` ON `assignment_attachments` (`asset_id`);
CREATE INDEX `assignment_attachments_assignment_idx` ON `assignment_attachments` (`organization_id`,`assignment_id`,`created_at`);
PRAGMA optimize;
