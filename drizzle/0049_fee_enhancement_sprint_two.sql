CREATE TABLE `fee_concessions` (
  `id` text PRIMARY KEY NOT NULL,
  `organization_id` text NOT NULL REFERENCES `organizations`(`id`) ON DELETE cascade,
  `campus_id` text NOT NULL REFERENCES `campuses`(`id`) ON DELETE cascade,
  `academic_year_id` text NOT NULL REFERENCES `academic_years`(`id`) ON DELETE restrict,
  `student_id` text NOT NULL REFERENCES `students`(`id`) ON DELETE cascade,
  `fee_category_id` text REFERENCES `fee_categories`(`id`) ON DELETE restrict,
  `name` text NOT NULL,
  `concession_type` text NOT NULL CHECK (`concession_type` IN ('fixed','percentage')),
  `value` integer NOT NULL CHECK (`value` > 0),
  `starts_on` text NOT NULL,
  `ends_on` text,
  `reason` text NOT NULL,
  `status` text NOT NULL DEFAULT 'pending' CHECK (`status` IN ('pending','approved','rejected','inactive','archived')),
  `requested_by` text NOT NULL REFERENCES `users`(`id`),
  `decided_by` text REFERENCES `users`(`id`),
  `decided_at` integer,
  `decision_notes` text,
  `created_at` integer NOT NULL DEFAULT (unixepoch() * 1000),
  `updated_at` integer NOT NULL DEFAULT (unixepoch() * 1000)
);
CREATE INDEX `fee_concessions_student_idx` ON `fee_concessions` (`organization_id`,`campus_id`,`student_id`,`status`);

CREATE TABLE `fee_invoice_concessions` (
  `id` text PRIMARY KEY NOT NULL,
  `organization_id` text NOT NULL REFERENCES `organizations`(`id`) ON DELETE cascade,
  `invoice_id` text NOT NULL REFERENCES `fee_invoices`(`id`) ON DELETE cascade,
  `concession_id` text NOT NULL REFERENCES `fee_concessions`(`id`) ON DELETE restrict,
  `description` text NOT NULL,
  `applied_amount` integer NOT NULL CHECK (`applied_amount` >= 0),
  `created_at` integer NOT NULL DEFAULT (unixepoch() * 1000)
);
CREATE UNIQUE INDEX `fee_invoice_concession_uq` ON `fee_invoice_concessions` (`invoice_id`,`concession_id`);

CREATE TABLE `fee_installment_plans` (
  `id` text PRIMARY KEY NOT NULL,
  `organization_id` text NOT NULL REFERENCES `organizations`(`id`) ON DELETE cascade,
  `campus_id` text NOT NULL REFERENCES `campuses`(`id`) ON DELETE cascade,
  `invoice_id` text NOT NULL REFERENCES `fee_invoices`(`id`) ON DELETE restrict,
  `student_id` text NOT NULL REFERENCES `students`(`id`) ON DELETE restrict,
  `plan_number` text NOT NULL,
  `original_amount` integer NOT NULL CHECK (`original_amount` > 0),
  `installment_count` integer NOT NULL CHECK (`installment_count` BETWEEN 2 AND 12),
  `notes` text,
  `status` text NOT NULL DEFAULT 'active' CHECK (`status` IN ('active','completed','cancelled')),
  `created_by` text NOT NULL REFERENCES `users`(`id`),
  `created_at` integer NOT NULL DEFAULT (unixepoch() * 1000),
  `updated_at` integer NOT NULL DEFAULT (unixepoch() * 1000)
);
CREATE UNIQUE INDEX `fee_installment_plan_invoice_uq` ON `fee_installment_plans` (`invoice_id`);
CREATE UNIQUE INDEX `fee_installment_plan_number_uq` ON `fee_installment_plans` (`organization_id`,`plan_number`);

CREATE TABLE `fee_installments` (
  `id` text PRIMARY KEY NOT NULL,
  `organization_id` text NOT NULL REFERENCES `organizations`(`id`) ON DELETE cascade,
  `plan_id` text NOT NULL REFERENCES `fee_installment_plans`(`id`) ON DELETE cascade,
  `sequence_number` integer NOT NULL,
  `due_on` text NOT NULL,
  `amount` integer NOT NULL CHECK (`amount` > 0),
  `created_at` integer NOT NULL DEFAULT (unixepoch() * 1000)
);
CREATE UNIQUE INDEX `fee_installment_sequence_uq` ON `fee_installments` (`plan_id`,`sequence_number`);

CREATE TABLE `student_fee_credit_transactions` (
  `id` text PRIMARY KEY NOT NULL,
  `organization_id` text NOT NULL REFERENCES `organizations`(`id`) ON DELETE cascade,
  `campus_id` text NOT NULL REFERENCES `campuses`(`id`) ON DELETE cascade,
  `student_id` text NOT NULL REFERENCES `students`(`id`) ON DELETE restrict,
  `invoice_id` text REFERENCES `fee_invoices`(`id`) ON DELETE restrict,
  `financial_account_id` text REFERENCES `financial_accounts`(`id`) ON DELETE restrict,
  `transaction_type` text NOT NULL CHECK (`transaction_type` IN ('deposit','application','deposit_reversal','application_reversal')),
  `amount` integer NOT NULL CHECK (`amount` != 0),
  `transaction_date` text NOT NULL,
  `payment_method` text,
  `reference_number` text,
  `notes` text,
  `reversal_of_id` text REFERENCES `student_fee_credit_transactions`(`id`) ON DELETE restrict,
  `status` text NOT NULL DEFAULT 'posted' CHECK (`status` IN ('posted','reversed')),
  `created_by` text NOT NULL REFERENCES `users`(`id`),
  `created_at` integer NOT NULL DEFAULT (unixepoch() * 1000)
);
CREATE INDEX `student_fee_credit_student_idx` ON `student_fee_credit_transactions` (`organization_id`,`campus_id`,`student_id`,`status`);
CREATE INDEX `student_fee_credit_account_idx` ON `student_fee_credit_transactions` (`organization_id`,`financial_account_id`,`transaction_date`);
