ALTER TABLE `staff_salary_assignments` ADD COLUMN `pay_basis` text DEFAULT 'monthly' NOT NULL;
ALTER TABLE `staff_salary_assignments` ADD COLUMN `hours_per_day` real DEFAULT 8 NOT NULL;
ALTER TABLE `staff_salary_assignments` ADD COLUMN `tax_exempt` integer DEFAULT 0 NOT NULL;
ALTER TABLE `staff_salary_assignments` ADD COLUMN `loan_return_policy` integer DEFAULT 0 NOT NULL;
