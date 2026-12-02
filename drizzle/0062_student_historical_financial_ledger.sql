ALTER TABLE `migration_batches` ADD COLUMN `posted_by` text REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `migration_batches` ADD COLUMN `posted_at` integer;

CREATE TABLE `student_historical_ledger_entries` (
  `id` text PRIMARY KEY NOT NULL,
  `organization_id` text NOT NULL REFERENCES `organizations`(`id`) ON DELETE cascade,
  `campus_id` text NOT NULL REFERENCES `campuses`(`id`) ON DELETE cascade,
  `student_id` text NOT NULL REFERENCES `students`(`id`) ON DELETE cascade,
  `migration_batch_id` text REFERENCES `migration_batches`(`id`) ON DELETE set null,
  `source_system` text DEFAULT 'legacy_sms' NOT NULL,
  `source_reference` text NOT NULL,
  `transaction_date` text NOT NULL,
  `transaction_type` text NOT NULL,
  `description` text NOT NULL,
  `debit` integer DEFAULT 0 NOT NULL,
  `credit` integer DEFAULT 0 NOT NULL,
  `running_balance` integer DEFAULT 0 NOT NULL,
  `created_by` text REFERENCES `users`(`id`) ON DELETE no action,
  `created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL
);
CREATE UNIQUE INDEX `student_historical_ledger_source_uq` ON `student_historical_ledger_entries` (`organization_id`,`source_system`,`source_reference`);
CREATE INDEX `student_historical_ledger_student_date_idx` ON `student_historical_ledger_entries` (`organization_id`,`student_id`,`transaction_date`);
