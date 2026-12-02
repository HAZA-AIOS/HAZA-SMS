CREATE TABLE `performance_daily_aggregates` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`day_start` integer NOT NULL,
	`sample_count` integer DEFAULT 0 NOT NULL,
	`response_ms_total` integer DEFAULT 0 NOT NULL,
	`response_ms_max` integer DEFAULT 0 NOT NULL,
	`failed_count` integer DEFAULT 0 NOT NULL,
	`slow_count` integer DEFAULT 0 NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `performance_daily_aggregates_org_day_uq` ON `performance_daily_aggregates` (`organization_id`,`day_start`);
--> statement-breakpoint
CREATE INDEX `performance_daily_aggregates_org_created_idx` ON `performance_daily_aggregates` (`organization_id`,`created_at`);
--> statement-breakpoint
PRAGMA optimize;
