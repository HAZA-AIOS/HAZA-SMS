CREATE TABLE `student_family_contacts` (
	`student_id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`phone` text,
	`email` text,
	`home_address` text,
	`revision` text NOT NULL,
	`updated_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`student_id`) REFERENCES `students`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade
);
