CREATE TABLE `assignment_submissions` (
 `id` text PRIMARY KEY NOT NULL,
 `organization_id` text NOT NULL REFERENCES `organizations`(`id`) ON DELETE cascade,
 `assignment_id` text NOT NULL REFERENCES `assignments`(`id`) ON DELETE cascade,
 `student_id` text NOT NULL REFERENCES `students`(`id`) ON DELETE cascade,
 `attempt_no` integer DEFAULT 1 NOT NULL,
 `student_note` text,
 `status` text DEFAULT 'draft' NOT NULL,
 `submitted_at` integer,
 `is_late` integer DEFAULT 0 NOT NULL,
 `score` real,
 `teacher_feedback` text,
 `private_note` text,
 `feedback_by` text REFERENCES `users`(`id`) ON DELETE set null,
 `feedback_at` integer,
 `returned_at` integer,
 `resubmission_allowed` integer DEFAULT 0 NOT NULL,
 `created_at` integer DEFAULT (unixepoch()*1000) NOT NULL,
 `updated_at` integer DEFAULT (unixepoch()*1000) NOT NULL
);
CREATE UNIQUE INDEX `assignment_submission_attempt_uq` ON `assignment_submissions` (`organization_id`,`assignment_id`,`student_id`,`attempt_no`);
CREATE INDEX `assignment_submission_inbox_idx` ON `assignment_submissions` (`organization_id`,`status`,`submitted_at`);
CREATE INDEX `assignment_submission_student_idx` ON `assignment_submissions` (`organization_id`,`student_id`,`updated_at`);

CREATE TABLE `submission_attachments` (
 `id` text PRIMARY KEY NOT NULL,
 `organization_id` text NOT NULL REFERENCES `organizations`(`id`) ON DELETE cascade,
 `submission_id` text NOT NULL REFERENCES `assignment_submissions`(`id`) ON DELETE cascade,
 `asset_id` text NOT NULL REFERENCES `storage_assets`(`id`) ON DELETE cascade,
 `created_by` text NOT NULL REFERENCES `users`(`id`),
 `created_at` integer DEFAULT (unixepoch()*1000) NOT NULL
);
CREATE INDEX `submission_attachment_submission_idx` ON `submission_attachments` (`organization_id`,`submission_id`);

CREATE TABLE `submission_comments` (
 `id` text PRIMARY KEY NOT NULL,
 `organization_id` text NOT NULL REFERENCES `organizations`(`id`) ON DELETE cascade,
 `submission_id` text NOT NULL REFERENCES `assignment_submissions`(`id`) ON DELETE cascade,
 `author_user_id` text NOT NULL REFERENCES `users`(`id`),
 `author_role` text NOT NULL,
 `body` text NOT NULL,
 `visible_to_student` integer DEFAULT 1 NOT NULL,
 `created_at` integer DEFAULT (unixepoch()*1000) NOT NULL,
 `updated_at` integer DEFAULT (unixepoch()*1000) NOT NULL
);
CREATE INDEX `submission_comment_thread_idx` ON `submission_comments` (`organization_id`,`submission_id`,`created_at`);
PRAGMA optimize;
