CREATE TABLE `resilience_drill_policies` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`enabled` integer DEFAULT 1 NOT NULL,
	`frequency_days` integer DEFAULT 90 NOT NULL,
	`reminder_days` integer DEFAULT 14 NOT NULL,
	`updated_by` text NOT NULL,
	`last_evaluated_at` integer,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE cascade,
	FOREIGN KEY (`updated_by`) REFERENCES `users`(`id`) ON DELETE restrict
);
--> statement-breakpoint
CREATE UNIQUE INDEX `resilience_drill_policies_org_uq` ON `resilience_drill_policies` (`organization_id`);
--> statement-breakpoint
CREATE TABLE `resilience_drills` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`drill_type` text NOT NULL,
	`status` text DEFAULT 'planned' NOT NULL,
	`title` text NOT NULL,
	`scenario` text NOT NULL,
	`scheduled_for` integer NOT NULL,
	`coordinator_user_id` text NOT NULL,
	`result` text,
	`readiness_score` integer,
	`summary` text,
	`lessons_learned` text,
	`next_actions` text,
	`started_at` integer,
	`completed_at` integer,
	`created_by` text NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE cascade,
	FOREIGN KEY (`coordinator_user_id`) REFERENCES `users`(`id`) ON DELETE restrict,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON DELETE restrict
);
--> statement-breakpoint
CREATE INDEX `resilience_drills_org_status_scheduled_idx` ON `resilience_drills` (`organization_id`,`status`,`scheduled_for`);
--> statement-breakpoint
CREATE INDEX `resilience_drills_org_type_completed_idx` ON `resilience_drills` (`organization_id`,`drill_type`,`completed_at`);
--> statement-breakpoint
CREATE TABLE `resilience_drill_steps` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`drill_id` text NOT NULL,
	`step_key` text NOT NULL,
	`title` text NOT NULL,
	`instructions` text NOT NULL,
	`position` integer NOT NULL,
	`is_critical` integer DEFAULT 0 NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`evidence_note` text,
	`completed_by` text,
	`completed_at` integer,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE cascade,
	FOREIGN KEY (`drill_id`) REFERENCES `resilience_drills`(`id`) ON DELETE cascade,
	FOREIGN KEY (`completed_by`) REFERENCES `users`(`id`) ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `resilience_drill_steps_drill_key_uq` ON `resilience_drill_steps` (`drill_id`,`step_key`);
--> statement-breakpoint
CREATE INDEX `resilience_drill_steps_org_drill_idx` ON `resilience_drill_steps` (`organization_id`,`drill_id`,`position`);
--> statement-breakpoint
PRAGMA optimize;
