CREATE TABLE IF NOT EXISTS `finance_partners` (
  `id` text PRIMARY KEY NOT NULL,
  `organization_id` text NOT NULL REFERENCES `organizations`(`id`) ON DELETE cascade,
  `campus_id` text NOT NULL REFERENCES `campuses`(`id`) ON DELETE cascade,
  `name` text NOT NULL,
  `share_percent` real NOT NULL DEFAULT 0,
  `opening_capital` integer NOT NULL DEFAULT 0,
  `status` text NOT NULL DEFAULT 'active',
  `created_by` text NOT NULL REFERENCES `users`(`id`) ON DELETE restrict,
  `created_at` integer NOT NULL DEFAULT (unixepoch() * 1000),
  `updated_at` integer NOT NULL DEFAULT (unixepoch() * 1000)
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `finance_partners_campus_name_uq` ON `finance_partners` (`organization_id`,`campus_id`,`name`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `finance_partners_scope_status_idx` ON `finance_partners` (`organization_id`,`campus_id`,`status`,`name`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `finance_partner_entries` (
  `id` text PRIMARY KEY NOT NULL,
  `organization_id` text NOT NULL REFERENCES `organizations`(`id`) ON DELETE cascade,
  `campus_id` text NOT NULL REFERENCES `campuses`(`id`) ON DELETE cascade,
  `partner_id` text NOT NULL REFERENCES `finance_partners`(`id`) ON DELETE restrict,
  `entry_type` text NOT NULL CHECK (`entry_type` IN ('contribution','drawing','profit_share','loss_share')),
  `entry_date` text NOT NULL,
  `amount` integer NOT NULL CHECK (`amount` > 0),
  `reference` text,
  `description` text NOT NULL,
  `status` text NOT NULL DEFAULT 'posted' CHECK (`status` IN ('posted','void')),
  `created_by` text NOT NULL REFERENCES `users`(`id`) ON DELETE restrict,
  `created_at` integer NOT NULL DEFAULT (unixepoch() * 1000),
  `updated_at` integer NOT NULL DEFAULT (unixepoch() * 1000)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `finance_partner_entries_ledger_idx` ON `finance_partner_entries` (`organization_id`,`campus_id`,`partner_id`,`entry_date`,`created_at`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `finance_partner_entries_status_idx` ON `finance_partner_entries` (`organization_id`,`campus_id`,`status`,`entry_type`);
