CREATE TABLE `lms_settings` (
  `id` text PRIMARY KEY NOT NULL,
  `organization_id` text NOT NULL REFERENCES `organizations`(`id`) ON DELETE cascade,
  `default_landing_tab` text DEFAULT 'overview' NOT NULL,
  `show_student_progress` integer DEFAULT 1 NOT NULL,
  `show_parent_progress` integer DEFAULT 1 NOT NULL,
  `teacher_can_publish` integer DEFAULT 1 NOT NULL,
  `require_plan_review` integer DEFAULT 0 NOT NULL,
  `activity_retention_months` integer DEFAULT 36 NOT NULL,
  `updated_by` text REFERENCES `users`(`id`) ON DELETE set null,
  `created_at` integer DEFAULT (unixepoch()*1000) NOT NULL,
  `updated_at` integer DEFAULT (unixepoch()*1000) NOT NULL
);
CREATE UNIQUE INDEX `lms_settings_org_uq` ON `lms_settings` (`organization_id`);

CREATE TABLE `lms_activity_events` (
  `id` text PRIMARY KEY NOT NULL,
  `organization_id` text NOT NULL REFERENCES `organizations`(`id`) ON DELETE cascade,
  `campus_id` text REFERENCES `campuses`(`id`) ON DELETE set null,
  `academic_year_id` text REFERENCES `academic_years`(`id`) ON DELETE set null,
  `event_type` text NOT NULL,
  `entity_type` text NOT NULL,
  `entity_id` text,
  `title` text NOT NULL,
  `detail` text,
  `actor_user_id` text REFERENCES `users`(`id`) ON DELETE set null,
  `occurred_at` integer DEFAULT (unixepoch()*1000) NOT NULL,
  `metadata_json` text DEFAULT '{}' NOT NULL
);
CREATE INDEX `lms_activity_org_time_idx` ON `lms_activity_events` (`organization_id`,`occurred_at`);
CREATE INDEX `lms_activity_campus_time_idx` ON `lms_activity_events` (`organization_id`,`campus_id`,`occurred_at`);

CREATE TABLE `lms_teacher_dashboard_preferences` (
  `id` text PRIMARY KEY NOT NULL,
  `organization_id` text NOT NULL REFERENCES `organizations`(`id`) ON DELETE cascade,
  `user_id` text NOT NULL REFERENCES `users`(`id`) ON DELETE cascade,
  `academic_year_id` text REFERENCES `academic_years`(`id`) ON DELETE set null,
  `campus_id` text REFERENCES `campuses`(`id`) ON DELETE set null,
  `class_id` text REFERENCES `classes`(`id`) ON DELETE set null,
  `section_id` text REFERENCES `sections`(`id`) ON DELETE set null,
  `subject_id` text REFERENCES `subjects`(`id`) ON DELETE set null,
  `active_tab` text DEFAULT 'overview' NOT NULL,
  `created_at` integer DEFAULT (unixepoch()*1000) NOT NULL,
  `updated_at` integer DEFAULT (unixepoch()*1000) NOT NULL
);
CREATE UNIQUE INDEX `lms_dashboard_preferences_user_uq` ON `lms_teacher_dashboard_preferences` (`organization_id`,`user_id`);

INSERT OR IGNORE INTO `permissions` (`id`,`code`,`module`,`action`,`sensitive`) VALUES
('perm-lms-plan','lms.plan','learning','create and edit assigned-scope LMS plans',0),
('perm-lms-publish','lms.publish','learning','publish LMS plans and activities',0),
('perm-lms-review','lms.review','learning','review and approve LMS academic content',0),
('perm-lms-settings-manage','lms.settings.manage','learning','manage organization LMS settings',1),
('perm-lms-analytics-view','lms.analytics.view','learning','view authorized LMS analytics',0);

INSERT OR IGNORE INTO `role_permissions` (`role_id`,`permission_id`)
SELECT r.id,p.id FROM roles r JOIN permissions p ON p.code IN ('lms.plan','lms.publish','lms.review','lms.settings.manage','lms.analytics.view')
WHERE r.key IN ('super_administrator','school_administrator','campus_administrator');

INSERT OR IGNORE INTO `role_permissions` (`role_id`,`permission_id`)
SELECT r.id,p.id FROM roles r JOIN permissions p ON p.code IN ('lms.plan','lms.publish')
WHERE r.key='teacher';

PRAGMA optimize;
