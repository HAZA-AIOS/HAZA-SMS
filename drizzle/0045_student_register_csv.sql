ALTER TABLE `students` ADD `mother_occupation` text;
--> statement-breakpoint
ALTER TABLE `students` ADD `monthly_fee` integer;
--> statement-breakpoint
ALTER TABLE `students` ADD `opening_balance_due` integer DEFAULT 0 NOT NULL;
