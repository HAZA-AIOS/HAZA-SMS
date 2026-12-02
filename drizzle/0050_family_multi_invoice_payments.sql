CREATE TABLE `fee_payment_batches` (
 `id` text PRIMARY KEY NOT NULL,
 `organization_id` text NOT NULL REFERENCES `organizations`(`id`) ON DELETE cascade,
 `campus_id` text NOT NULL REFERENCES `campuses`(`id`) ON DELETE cascade,
 `family_id` text REFERENCES `families`(`id`) ON DELETE restrict,
 `receipt_number` text NOT NULL,
 `total_amount` integer NOT NULL CHECK (`total_amount` > 0),
 `payment_date` text NOT NULL,
 `payment_method` text NOT NULL,
 `financial_account_id` text NOT NULL REFERENCES `financial_accounts`(`id`) ON DELETE restrict,
 `reference_number` text,
 `notes` text,
 `status` text NOT NULL DEFAULT 'posted' CHECK (`status` IN ('posted','reversed')),
 `received_by` text NOT NULL REFERENCES `users`(`id`),
 `created_at` integer NOT NULL DEFAULT (unixepoch() * 1000),
 `updated_at` integer NOT NULL DEFAULT (unixepoch() * 1000)
);
CREATE UNIQUE INDEX `fee_payment_batch_receipt_uq` ON `fee_payment_batches` (`organization_id`,`receipt_number`);
CREATE INDEX `fee_payment_batch_family_idx` ON `fee_payment_batches` (`organization_id`,`campus_id`,`family_id`,`payment_date`);
CREATE TABLE `fee_payment_batch_items` (
 `id` text PRIMARY KEY NOT NULL,
 `organization_id` text NOT NULL REFERENCES `organizations`(`id`) ON DELETE cascade,
 `batch_id` text NOT NULL REFERENCES `fee_payment_batches`(`id`) ON DELETE restrict,
 `payment_id` text NOT NULL REFERENCES `fee_payments`(`id`) ON DELETE restrict,
 `invoice_id` text NOT NULL REFERENCES `fee_invoices`(`id`) ON DELETE restrict,
 `student_id` text NOT NULL REFERENCES `students`(`id`) ON DELETE restrict,
 `allocated_amount` integer NOT NULL CHECK (`allocated_amount` > 0),
 `created_at` integer NOT NULL DEFAULT (unixepoch() * 1000)
);
CREATE UNIQUE INDEX `fee_payment_batch_invoice_uq` ON `fee_payment_batch_items` (`batch_id`,`invoice_id`);
CREATE UNIQUE INDEX `fee_payment_batch_payment_uq` ON `fee_payment_batch_items` (`payment_id`);
