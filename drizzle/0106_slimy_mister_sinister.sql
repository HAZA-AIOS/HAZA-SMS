ALTER TABLE `student_historical_ledger_entries` ADD `deleted_at` integer;
--> statement-breakpoint
ALTER TABLE `student_historical_ledger_entries` ADD `deleted_by` text REFERENCES users(id) ON DELETE SET NULL;
--> statement-breakpoint
ALTER TABLE `student_historical_ledger_entries` ADD `deleted_reason` text;
--> statement-breakpoint
CREATE INDEX `student_historical_ledger_active_idx` ON `student_historical_ledger_entries` (`organization_id`,`campus_id`,`student_id`,`deleted_at`,`transaction_date`);
