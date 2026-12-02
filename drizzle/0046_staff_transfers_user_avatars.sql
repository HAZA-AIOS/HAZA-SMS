ALTER TABLE `users` ADD `avatar_asset_id` text REFERENCES storage_assets(id) ON DELETE set null;
--> statement-breakpoint
CREATE TABLE `staff_transfer_events` (
  `id` text PRIMARY KEY NOT NULL,
  `organization_id` text NOT NULL REFERENCES organizations(id) ON DELETE cascade,
  `staff_id` text NOT NULL REFERENCES staff(id) ON DELETE cascade,
  `from_campus_id` text NOT NULL REFERENCES campuses(id) ON DELETE restrict,
  `to_campus_id` text NOT NULL REFERENCES campuses(id) ON DELETE restrict,
  `effective_on` text NOT NULL,
  `reason` text NOT NULL,
  `notes` text,
  `performed_by` text NOT NULL REFERENCES users(id) ON DELETE restrict,
  `created_at` integer DEFAULT (unixepoch()*1000) NOT NULL
);
--> statement-breakpoint
CREATE INDEX `staff_transfer_events_staff_idx` ON `staff_transfer_events` (`organization_id`,`staff_id`,`created_at`);
--> statement-breakpoint
CREATE INDEX `staff_transfer_events_campus_idx` ON `staff_transfer_events` (`organization_id`,`from_campus_id`,`to_campus_id`,`effective_on`);
