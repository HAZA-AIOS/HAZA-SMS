CREATE TABLE `compliance_settings` (`id` text PRIMARY KEY NOT NULL,`organization_id` text NOT NULL,`enabled` integer DEFAULT 1 NOT NULL,`collection_interval_hours` integer DEFAULT 24 NOT NULL,`evidence_freshness_days` integer DEFAULT 30 NOT NULL,`high_risk_threshold` integer DEFAULT 15 NOT NULL,`last_collected_at` integer,`updated_by` text NOT NULL,`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,`updated_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE cascade,FOREIGN KEY (`updated_by`) REFERENCES `users`(`id`) ON DELETE restrict);
--> statement-breakpoint
CREATE UNIQUE INDEX `compliance_settings_org_uq` ON `compliance_settings` (`organization_id`);
--> statement-breakpoint
CREATE INDEX `compliance_settings_due_idx` ON `compliance_settings` (`enabled`,`last_collected_at`);
--> statement-breakpoint
CREATE TABLE `compliance_controls` (`id` text PRIMARY KEY NOT NULL,`organization_id` text NOT NULL,`control_key` text NOT NULL,`category` text NOT NULL,`name` text NOT NULL,`description` text NOT NULL,`source_type` text NOT NULL,`owner_user_id` text NOT NULL,`enabled` integer DEFAULT 1 NOT NULL,`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,`updated_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE cascade,FOREIGN KEY (`owner_user_id`) REFERENCES `users`(`id`) ON DELETE restrict);
--> statement-breakpoint
CREATE UNIQUE INDEX `compliance_controls_org_key_uq` ON `compliance_controls` (`organization_id`,`control_key`);
--> statement-breakpoint
CREATE INDEX `compliance_controls_org_enabled_idx` ON `compliance_controls` (`organization_id`,`enabled`);
--> statement-breakpoint
CREATE TABLE `compliance_collection_runs` (`id` text PRIMARY KEY NOT NULL,`organization_id` text NOT NULL,`trigger_type` text DEFAULT 'scheduled' NOT NULL,`status` text NOT NULL,`control_count` integer DEFAULT 0 NOT NULL,`complete_count` integer DEFAULT 0 NOT NULL,`stale_count` integer DEFAULT 0 NOT NULL,`missing_count` integer DEFAULT 0 NOT NULL,`completeness_percent` real DEFAULT 0 NOT NULL,`collected_by` text,`completed_at` integer,`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE cascade,FOREIGN KEY (`collected_by`) REFERENCES `users`(`id`) ON DELETE set null);
--> statement-breakpoint
CREATE INDEX `compliance_collection_runs_org_created_idx` ON `compliance_collection_runs` (`organization_id`,`created_at`);
--> statement-breakpoint
CREATE TABLE `compliance_evidence_items` (`id` text PRIMARY KEY NOT NULL,`organization_id` text NOT NULL,`run_id` text NOT NULL,`control_id` text NOT NULL,`status` text NOT NULL,`record_count` integer DEFAULT 0 NOT NULL,`source_summary` text NOT NULL,`evidence_as_of` integer,`fresh_until` integer,`details_json` text DEFAULT '{}' NOT NULL,`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE cascade,FOREIGN KEY (`run_id`) REFERENCES `compliance_collection_runs`(`id`) ON DELETE cascade,FOREIGN KEY (`control_id`) REFERENCES `compliance_controls`(`id`) ON DELETE cascade);
--> statement-breakpoint
CREATE UNIQUE INDEX `compliance_evidence_run_control_uq` ON `compliance_evidence_items` (`run_id`,`control_id`);
--> statement-breakpoint
CREATE INDEX `compliance_evidence_org_status_idx` ON `compliance_evidence_items` (`organization_id`,`status`,`created_at`);
--> statement-breakpoint
CREATE TABLE `executive_risks` (`id` text PRIMARY KEY NOT NULL,`organization_id` text NOT NULL,`title` text NOT NULL,`category` text NOT NULL,`description` text,`likelihood` integer NOT NULL,`impact` integer NOT NULL,`risk_score` integer NOT NULL,`status` text DEFAULT 'open' NOT NULL,`owner_user_id` text NOT NULL,`treatment` text,`due_at` integer,`last_reviewed_at` integer,`created_by` text NOT NULL,`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,`updated_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE cascade,FOREIGN KEY (`owner_user_id`) REFERENCES `users`(`id`) ON DELETE restrict,FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON DELETE restrict);
--> statement-breakpoint
CREATE INDEX `executive_risks_org_status_score_idx` ON `executive_risks` (`organization_id`,`status`,`risk_score`);
--> statement-breakpoint
CREATE INDEX `executive_risks_org_due_idx` ON `executive_risks` (`organization_id`,`due_at`);
--> statement-breakpoint
CREATE TABLE `executive_risk_snapshots` (`id` text PRIMARY KEY NOT NULL,`organization_id` text NOT NULL,`open_count` integer DEFAULT 0 NOT NULL,`high_count` integer DEFAULT 0 NOT NULL,`average_score` real DEFAULT 0 NOT NULL,`recorded_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE cascade);
--> statement-breakpoint
CREATE INDEX `executive_risk_snapshots_org_recorded_idx` ON `executive_risk_snapshots` (`organization_id`,`recorded_at`);
--> statement-breakpoint
PRAGMA optimize;
