CREATE TABLE `school_demo_passes` (
	`visitor_key` text PRIMARY KEY NOT NULL,
	`starts_at` integer NOT NULL,
	`ends_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `school_demo_transfer_rows` (
	`run` text NOT NULL,
	`entity` text NOT NULL,
	`source_row` integer NOT NULL,
	`record_id` text,
	`payload` text,
	PRIMARY KEY(`run`, `entity`, `source_row`),
	CONSTRAINT "school_demo_transfer_verified" CHECK("school_demo_transfer_rows"."source_row" >= 0)
);
--> statement-breakpoint
CREATE INDEX `school_demo_transfer_ids` ON `school_demo_transfer_rows` (`run`,`entity`,`record_id`);