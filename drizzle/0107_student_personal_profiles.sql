CREATE TABLE `student_personal_profiles` (
	`account_id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`student_id` text NOT NULL,
	`display_name` text NOT NULL,
	`app_language` text DEFAULT 'en' NOT NULL,
	`personal_email` text,
	`personal_phone` text,
	`updated_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`account_id`) REFERENCES `managed_accounts`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`student_id`) REFERENCES `students`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "student_personal_profiles_language" CHECK("student_personal_profiles"."app_language" IN ('en','ur'))
);
