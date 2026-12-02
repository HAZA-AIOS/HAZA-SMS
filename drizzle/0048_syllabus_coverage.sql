CREATE TABLE `syllabus_items` (
  `id` text PRIMARY KEY NOT NULL,
  `organization_id` text NOT NULL REFERENCES `organizations`(`id`) ON DELETE cascade,
  `campus_id` text NOT NULL REFERENCES `campuses`(`id`) ON DELETE cascade,
  `academic_year_id` text NOT NULL REFERENCES `academic_years`(`id`) ON DELETE cascade,
  `class_id` text NOT NULL REFERENCES `classes`(`id`) ON DELETE cascade,
  `section_id` text REFERENCES `sections`(`id`) ON DELETE cascade,
  `subject_id` text NOT NULL REFERENCES `subjects`(`id`) ON DELETE restrict,
  `title` text NOT NULL,
  `description` text,
  `sequence_no` integer DEFAULT 1 NOT NULL,
  `planned_start` text,
  `planned_end` text,
  `coverage_status` text DEFAULT 'not_started' NOT NULL,
  `completed_on` text,
  `coverage_notes` text,
  `status` text DEFAULT 'active' NOT NULL,
  `created_by` text NOT NULL REFERENCES `users`(`id`),
  `updated_by` text REFERENCES `users`(`id`),
  `created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
  `updated_at` integer DEFAULT (unixepoch() * 1000) NOT NULL
);
CREATE INDEX `syllabus_items_scope_idx` ON `syllabus_items` (`organization_id`,`campus_id`,`academic_year_id`,`class_id`,`section_id`,`subject_id`);
CREATE INDEX `syllabus_items_progress_idx` ON `syllabus_items` (`organization_id`,`coverage_status`,`planned_end`);
