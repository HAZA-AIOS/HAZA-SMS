CREATE TABLE `study_recipients` (
	`assignment_id` text NOT NULL,
	`student_id` text NOT NULL,
	`revision` integer DEFAULT 0 NOT NULL,
	`submission_id` text,
	PRIMARY KEY(`assignment_id`, `student_id`),
	FOREIGN KEY (`assignment_id`) REFERENCES `study_tasks`(`assignment_id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`student_id`) REFERENCES `students`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`submission_id`) REFERENCES `assignment_submissions`(`id`) ON UPDATE no action ON DELETE restrict
);
--> statement-breakpoint
CREATE INDEX `study_student_tasks_idx` ON `study_recipients` (`student_id`,`assignment_id`);--> statement-breakpoint
CREATE TABLE `study_tasks` (
	`assignment_id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`worksheet_id` text NOT NULL,
	`max_points` real,
	`recipient_count` integer NOT NULL,
	FOREIGN KEY (`assignment_id`) REFERENCES `assignments`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "study_task_has_recipients" CHECK("study_tasks"."recipient_count" > 0)
);
--> statement-breakpoint
CREATE INDEX `study_task_sheet_idx` ON `study_tasks` (`organization_id`,`worksheet_id`);--> statement-breakpoint
CREATE TABLE `study_work_events` (
	`assignment_id` text NOT NULL,
	`student_id` text NOT NULL,
	`revision` integer NOT NULL,
	`actor_id` text NOT NULL,
	`action` text NOT NULL,
	`submission_id` text NOT NULL,
	`file_key` text,
	`mime` text,
	`score` real,
	`feedback` text,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`assignment_id`, `student_id`, `revision`),
	FOREIGN KEY (`assignment_id`) REFERENCES `study_tasks`(`assignment_id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`student_id`) REFERENCES `students`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`actor_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`submission_id`) REFERENCES `assignment_submissions`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `study_event_file_idx` ON `study_work_events` (`submission_id`,`action`);--> statement-breakpoint
CREATE TABLE `study_worksheets` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`campus_id` text,
	`grade_id` text,
	`title` text NOT NULL,
	`course` text NOT NULL,
	`chapter` text NOT NULL,
	`skill` text NOT NULL,
	`level` text NOT NULL,
	`language` text NOT NULL,
	`audience` text NOT NULL,
	`pages` integer NOT NULL,
	`file_key` text NOT NULL,
	`answer_key` text,
	`created_by` text NOT NULL,
	`created_at` integer NOT NULL,
	`archived_at` integer,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`campus_id`) REFERENCES `campuses`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `study_catalog_scope_idx` ON `study_worksheets` (`organization_id`,`campus_id`,`grade_id`,`archived_at`);