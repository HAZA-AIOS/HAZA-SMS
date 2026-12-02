CREATE TABLE `migration_batches` (
  `id` text PRIMARY KEY NOT NULL,
  `organization_id` text NOT NULL,
  `campus_id` text,
  `import_type` text NOT NULL,
  `source_file_name` text NOT NULL,
  `status` text DEFAULT 'validated' NOT NULL,
  `total_rows` integer DEFAULT 0 NOT NULL,
  `valid_rows` integer DEFAULT 0 NOT NULL,
  `warning_rows` integer DEFAULT 0 NOT NULL,
  `invalid_rows` integer DEFAULT 0 NOT NULL,
  `created_by` text,
  `created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
  FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade,
  FOREIGN KEY (`campus_id`) REFERENCES `campuses`(`id`) ON UPDATE no action ON DELETE set null,
  FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
CREATE INDEX `migration_batches_org_created_idx` ON `migration_batches` (`organization_id`,`created_at`);
CREATE TABLE `migration_staging_rows` (
  `id` text PRIMARY KEY NOT NULL,
  `batch_id` text NOT NULL,
  `row_number` integer NOT NULL,
  `status` text NOT NULL,
  `source_key` text,
  `data_json` text NOT NULL,
  `issues_json` text DEFAULT '[]' NOT NULL,
  `created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
  FOREIGN KEY (`batch_id`) REFERENCES `migration_batches`(`id`) ON UPDATE no action ON DELETE cascade
);
CREATE UNIQUE INDEX `migration_staging_rows_batch_row_uq` ON `migration_staging_rows` (`batch_id`,`row_number`);
CREATE INDEX `migration_staging_rows_batch_status_idx` ON `migration_staging_rows` (`batch_id`,`status`);
