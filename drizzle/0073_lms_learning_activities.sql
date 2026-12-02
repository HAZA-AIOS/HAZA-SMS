ALTER TABLE `assignments` ADD COLUMN `activity_type` text DEFAULT 'practice' NOT NULL;
ALTER TABLE `assignments` ADD COLUMN `available_from` integer;
ALTER TABLE `assignments` ADD COLUMN `estimated_minutes` integer DEFAULT 30 NOT NULL;
ALTER TABLE `assignments` ADD COLUMN `priority` text DEFAULT 'normal' NOT NULL;
ALTER TABLE `assignments` ADD COLUMN `allow_late_submission` integer DEFAULT 1 NOT NULL;
ALTER TABLE `assignments` ADD COLUMN `is_template` integer DEFAULT 0 NOT NULL;
ALTER TABLE `assignments` ADD COLUMN `copied_from_id` text;

CREATE TABLE `assignment_targets` (
 `id` text PRIMARY KEY NOT NULL,
 `organization_id` text NOT NULL REFERENCES `organizations`(`id`) ON DELETE cascade,
 `assignment_id` text NOT NULL REFERENCES `assignments`(`id`) ON DELETE cascade,
 `campus_id` text NOT NULL REFERENCES `campuses`(`id`) ON DELETE restrict,
 `class_id` text NOT NULL REFERENCES `classes`(`id`) ON DELETE restrict,
 `section_id` text REFERENCES `sections`(`id`) ON DELETE set null,
 `student_id` text REFERENCES `students`(`id`) ON DELETE set null,
 `created_at` integer DEFAULT (unixepoch()*1000) NOT NULL
);
CREATE UNIQUE INDEX `assignment_target_unique_idx` ON `assignment_targets` (`organization_id`,`assignment_id`,`class_id`,`section_id`,`student_id`);
CREATE INDEX `assignment_target_delivery_idx` ON `assignment_targets` (`organization_id`,`campus_id`,`class_id`,`section_id`,`student_id`);

CREATE TABLE `assignment_objectives` (
 `organization_id` text NOT NULL REFERENCES `organizations`(`id`) ON DELETE cascade,
 `assignment_id` text NOT NULL REFERENCES `assignments`(`id`) ON DELETE cascade,
 `objective_id` text NOT NULL REFERENCES `learning_objectives`(`id`) ON DELETE restrict,
 PRIMARY KEY (`organization_id`,`assignment_id`,`objective_id`)
);

CREATE INDEX `assignments_schedule_idx` ON `assignments` (`organization_id`,`available_from`,`due_at`,`status`);
CREATE INDEX `assignments_template_idx` ON `assignments` (`organization_id`,`is_template`,`subject_id`,`activity_type`);
PRAGMA optimize;
