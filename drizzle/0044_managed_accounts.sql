CREATE TABLE `managed_accounts` (
  `id` text PRIMARY KEY NOT NULL,
  `organization_id` text NOT NULL REFERENCES `organizations`(`id`) ON DELETE CASCADE,
  `user_id` text NOT NULL REFERENCES `users`(`id`) ON DELETE CASCADE,
  `username` text NOT NULL,
  `account_type` text NOT NULL,
  `student_id` text REFERENCES `students`(`id`) ON DELETE SET NULL,
  `guardian_id` text REFERENCES `guardians`(`id`) ON DELETE SET NULL,
  `staff_id` text REFERENCES `staff`(`id`) ON DELETE SET NULL,
  `password_hash` text NOT NULL,
  `password_salt` text NOT NULL,
  `password_iterations` integer NOT NULL DEFAULT 210000,
  `must_change_password` integer NOT NULL DEFAULT 1,
  `failed_attempts` integer NOT NULL DEFAULT 0,
  `locked_until` integer,
  `credentials_changed_at` integer NOT NULL DEFAULT (unixepoch() * 1000),
  `created_by` text NOT NULL REFERENCES `users`(`id`),
  `created_at` integer NOT NULL DEFAULT (unixepoch() * 1000),
  `updated_at` integer NOT NULL DEFAULT (unixepoch() * 1000),
  CONSTRAINT `managed_accounts_type_check` CHECK (`account_type` IN ('student','parent','staff','administrator')),
  CONSTRAINT `managed_accounts_link_check` CHECK (
    (`account_type`='student' AND `student_id` IS NOT NULL AND `guardian_id` IS NULL AND `staff_id` IS NULL) OR
    (`account_type`='parent' AND `student_id` IS NULL AND `guardian_id` IS NOT NULL AND `staff_id` IS NULL) OR
    (`account_type`='staff' AND `student_id` IS NULL AND `guardian_id` IS NULL AND `staff_id` IS NOT NULL) OR
    (`account_type`='administrator' AND `student_id` IS NULL AND `guardian_id` IS NULL)
  )
);
CREATE UNIQUE INDEX `managed_accounts_org_username_uq` ON `managed_accounts` (`organization_id`,`username`);
CREATE UNIQUE INDEX `managed_accounts_user_uq` ON `managed_accounts` (`user_id`);
CREATE UNIQUE INDEX `managed_accounts_student_uq` ON `managed_accounts` (`organization_id`,`student_id`) WHERE `student_id` IS NOT NULL;
CREATE UNIQUE INDEX `managed_accounts_guardian_uq` ON `managed_accounts` (`organization_id`,`guardian_id`) WHERE `guardian_id` IS NOT NULL;
CREATE UNIQUE INDEX `managed_accounts_staff_uq` ON `managed_accounts` (`organization_id`,`staff_id`) WHERE `staff_id` IS NOT NULL;

CREATE TABLE `managed_account_sessions` (
  `id` text PRIMARY KEY NOT NULL,
  `organization_id` text NOT NULL REFERENCES `organizations`(`id`) ON DELETE CASCADE,
  `account_id` text NOT NULL REFERENCES `managed_accounts`(`id`) ON DELETE CASCADE,
  `token_hash` text NOT NULL,
  `expires_at` integer NOT NULL,
  `last_seen_at` integer NOT NULL DEFAULT (unixepoch() * 1000),
  `created_at` integer NOT NULL DEFAULT (unixepoch() * 1000)
);
CREATE UNIQUE INDEX `managed_sessions_token_uq` ON `managed_account_sessions` (`token_hash`);
CREATE INDEX `managed_sessions_account_expiry_idx` ON `managed_account_sessions` (`account_id`,`expires_at`);
CREATE INDEX `managed_sessions_org_expiry_idx` ON `managed_account_sessions` (`organization_id`,`expires_at`);
