CREATE TABLE `slo_governance_settings` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`enabled` integer DEFAULT 1 NOT NULL,
	`review_interval_days` integer DEFAULT 90 NOT NULL,
	`next_review_at` integer NOT NULL,
	`last_evaluated_at` integer,
	`updated_by` text NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE cascade,
	FOREIGN KEY (`updated_by`) REFERENCES `users`(`id`) ON DELETE restrict
);
--> statement-breakpoint
CREATE UNIQUE INDEX `slo_governance_settings_org_uq` ON `slo_governance_settings` (`organization_id`);
--> statement-breakpoint
CREATE INDEX `slo_governance_settings_due_idx` ON `slo_governance_settings` (`enabled`,`next_review_at`);
--> statement-breakpoint
CREATE TABLE `service_level_objectives` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`objective_key` text NOT NULL,
	`name` text NOT NULL,
	`description` text NOT NULL,
	`indicator_type` text NOT NULL,
	`target_percent` real NOT NULL,
	`window_days` integer DEFAULT 30 NOT NULL,
	`threshold_value` real,
	`enabled` integer DEFAULT 1 NOT NULL,
	`owner_user_id` text NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE cascade,
	FOREIGN KEY (`owner_user_id`) REFERENCES `users`(`id`) ON DELETE restrict
);
--> statement-breakpoint
CREATE UNIQUE INDEX `service_level_objectives_org_key_uq` ON `service_level_objectives` (`organization_id`,`objective_key`);
--> statement-breakpoint
CREATE INDEX `service_level_objectives_org_enabled_idx` ON `service_level_objectives` (`organization_id`,`enabled`);
--> statement-breakpoint
CREATE TABLE `slo_evaluations` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`slo_id` text NOT NULL,
	`period_start` integer NOT NULL,
	`period_end` integer NOT NULL,
	`observed_percent` real,
	`sample_count` integer DEFAULT 0 NOT NULL,
	`good_count` integer DEFAULT 0 NOT NULL,
	`target_met` integer DEFAULT 0 NOT NULL,
	`error_budget_remaining_percent` real,
	`status` text NOT NULL,
	`details_json` text DEFAULT '{}' NOT NULL,
	`evaluated_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE cascade,
	FOREIGN KEY (`slo_id`) REFERENCES `service_level_objectives`(`id`) ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `slo_evaluations_org_slo_evaluated_idx` ON `slo_evaluations` (`organization_id`,`slo_id`,`evaluated_at`);
--> statement-breakpoint
CREATE INDEX `slo_evaluations_org_status_idx` ON `slo_evaluations` (`organization_id`,`status`,`evaluated_at`);
--> statement-breakpoint
CREATE TABLE `continuity_role_assignments` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`role_code` text NOT NULL,
	`primary_user_id` text NOT NULL,
	`alternate_user_id` text,
	`instructions` text,
	`reviewed_by` text NOT NULL,
	`reviewed_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE cascade,
	FOREIGN KEY (`primary_user_id`) REFERENCES `users`(`id`) ON DELETE restrict,
	FOREIGN KEY (`alternate_user_id`) REFERENCES `users`(`id`) ON DELETE set null,
	FOREIGN KEY (`reviewed_by`) REFERENCES `users`(`id`) ON DELETE restrict
);
--> statement-breakpoint
CREATE UNIQUE INDEX `continuity_role_assignments_org_role_uq` ON `continuity_role_assignments` (`organization_id`,`role_code`);
--> statement-breakpoint
CREATE TABLE `continuity_governance_reviews` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`period_start` integer NOT NULL,
	`period_end` integer NOT NULL,
	`outcome` text NOT NULL,
	`overall_score` integer NOT NULL,
	`summary` text NOT NULL,
	`decisions` text,
	`action_items` text,
	`approved_by` text NOT NULL,
	`approved_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE cascade,
	FOREIGN KEY (`approved_by`) REFERENCES `users`(`id`) ON DELETE restrict
);
--> statement-breakpoint
CREATE INDEX `continuity_governance_reviews_org_approved_idx` ON `continuity_governance_reviews` (`organization_id`,`approved_at`);
--> statement-breakpoint
PRAGMA optimize;
