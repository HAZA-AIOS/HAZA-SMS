ALTER TABLE `payroll_payments` ADD COLUMN `financial_account_id` text REFERENCES `financial_accounts`(`id`) ON DELETE restrict;
CREATE INDEX `payroll_payments_account_date_idx` ON `payroll_payments` (`organization_id`,`campus_id`,`financial_account_id`,`payment_date`);
