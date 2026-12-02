CREATE TABLE `lms_units` (
  `id` text PRIMARY KEY NOT NULL,
  `organization_id` text NOT NULL REFERENCES `organizations`(`id`) ON DELETE cascade,
  `campus_id` text NOT NULL REFERENCES `campuses`(`id`) ON DELETE restrict,
  `academic_year_id` text NOT NULL REFERENCES `academic_years`(`id`) ON DELETE restrict,
  `term_id` text REFERENCES `academic_terms`(`id`) ON DELETE set null,
  `grade_level_id` text NOT NULL REFERENCES `grade_levels`(`id`) ON DELETE restrict,
  `class_id` text NOT NULL REFERENCES `classes`(`id`) ON DELETE restrict,
  `section_id` text REFERENCES `sections`(`id`) ON DELETE set null,
  `subject_id` text NOT NULL REFERENCES `subjects`(`id`) ON DELETE restrict,
  `code` text NOT NULL,
  `title` text NOT NULL,
  `description` text,
  `essential_questions` text,
  `expected_periods` integer DEFAULT 1 NOT NULL,
  `starts_on` text,
  `ends_on` text,
  `status` text DEFAULT 'draft' NOT NULL,
  `created_by` text NOT NULL REFERENCES `users`(`id`),
  `submitted_at` integer,
  `reviewed_by` text REFERENCES `users`(`id`) ON DELETE set null,
  `reviewed_at` integer,
  `review_notes` text,
  `created_at` integer DEFAULT (unixepoch()*1000) NOT NULL,
  `updated_at` integer DEFAULT (unixepoch()*1000) NOT NULL
);
CREATE UNIQUE INDEX `lms_unit_scope_code_uq` ON `lms_units` (`organization_id`,`academic_year_id`,`class_id`,`section_id`,`subject_id`,`code`);
CREATE INDEX `lms_unit_scope_status_idx` ON `lms_units` (`organization_id`,`campus_id`,`academic_year_id`,`status`);
CREATE INDEX `lms_unit_calendar_idx` ON `lms_units` (`organization_id`,`starts_on`,`ends_on`);

CREATE TABLE `lms_unit_objectives` (
  `id` text PRIMARY KEY NOT NULL,
  `organization_id` text NOT NULL REFERENCES `organizations`(`id`) ON DELETE cascade,
  `unit_id` text NOT NULL REFERENCES `lms_units`(`id`) ON DELETE cascade,
  `objective_id` text NOT NULL REFERENCES `learning_objectives`(`id`) ON DELETE restrict,
  `sequence_no` integer DEFAULT 1 NOT NULL,
  `created_at` integer DEFAULT (unixepoch()*1000) NOT NULL
);
CREATE UNIQUE INDEX `lms_unit_objective_uq` ON `lms_unit_objectives` (`organization_id`,`unit_id`,`objective_id`);

CREATE TABLE `lms_lesson_plans` (
  `id` text PRIMARY KEY NOT NULL,
  `organization_id` text NOT NULL REFERENCES `organizations`(`id`) ON DELETE cascade,
  `unit_id` text NOT NULL REFERENCES `lms_units`(`id`) ON DELETE cascade,
  `teacher_staff_id` text REFERENCES `staff`(`id`) ON DELETE set null,
  `title` text NOT NULL,
  `lesson_date` text NOT NULL,
  `period_number` integer,
  `duration_minutes` integer DEFAULT 40 NOT NULL,
  `learning_intention` text NOT NULL,
  `success_criteria` text,
  `starter_activity` text,
  `direct_instruction` text,
  `guided_practice` text,
  `independent_practice` text,
  `differentiation` text,
  `assessment_strategy` text,
  `homework` text,
  `resources_required` text,
  `reflection_notes` text,
  `status` text DEFAULT 'draft' NOT NULL,
  `created_by` text NOT NULL REFERENCES `users`(`id`),
  `submitted_at` integer,
  `reviewed_by` text REFERENCES `users`(`id`) ON DELETE set null,
  `reviewed_at` integer,
  `review_notes` text,
  `created_at` integer DEFAULT (unixepoch()*1000) NOT NULL,
  `updated_at` integer DEFAULT (unixepoch()*1000) NOT NULL
);
CREATE INDEX `lms_lesson_unit_date_idx` ON `lms_lesson_plans` (`organization_id`,`unit_id`,`lesson_date`);
CREATE INDEX `lms_lesson_teacher_status_idx` ON `lms_lesson_plans` (`organization_id`,`teacher_staff_id`,`status`);

CREATE TABLE `lms_lesson_objectives` (
  `id` text PRIMARY KEY NOT NULL,
  `organization_id` text NOT NULL REFERENCES `organizations`(`id`) ON DELETE cascade,
  `lesson_plan_id` text NOT NULL REFERENCES `lms_lesson_plans`(`id`) ON DELETE cascade,
  `objective_id` text NOT NULL REFERENCES `learning_objectives`(`id`) ON DELETE restrict,
  `created_at` integer DEFAULT (unixepoch()*1000) NOT NULL
);
CREATE UNIQUE INDEX `lms_lesson_objective_uq` ON `lms_lesson_objectives` (`organization_id`,`lesson_plan_id`,`objective_id`);

PRAGMA optimize;
