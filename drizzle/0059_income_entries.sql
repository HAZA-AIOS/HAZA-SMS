CREATE TABLE `income_entries` (
 `id` text PRIMARY KEY NOT NULL,
 `organization_id` text NOT NULL REFERENCES `organizations`(`id`) ON DELETE cascade,
 `campus_id` text NOT NULL REFERENCES `campuses`(`id`) ON DELETE cascade,
 `financial_account_id` text NOT NULL REFERENCES `financial_accounts`(`id`) ON DELETE restrict,
 `income_date` text NOT NULL,
 `income_type` text NOT NULL,
 `amount` integer NOT NULL,
 `received_from` text NOT NULL,
 `description` text NOT NULL,
 `payment_method` text NOT NULL DEFAULT 'cash',
 `reference_number` text,
 `status` text NOT NULL DEFAULT 'posted',
 `created_by` text NOT NULL REFERENCES `users`(`id`) ON DELETE restrict,
 `created_at` integer NOT NULL DEFAULT (unixepoch() * 1000),
 `updated_at` integer NOT NULL DEFAULT (unixepoch() * 1000)
);

CREATE INDEX `income_entries_scope_date_idx` ON `income_entries` (`organization_id`,`campus_id`,`income_date`,`status`);
CREATE INDEX `income_entries_account_date_idx` ON `income_entries` (`organization_id`,`campus_id`,`financial_account_id`,`income_date`,`status`);
