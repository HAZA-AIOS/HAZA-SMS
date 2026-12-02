CREATE TABLE `curriculum_frameworks` (
  `id` text PRIMARY KEY NOT NULL,
  `organization_id` text NOT NULL REFERENCES `organizations`(`id`) ON DELETE cascade,
  `name` text NOT NULL,
  `code` text NOT NULL,
  `description` text,
  `version_label` text,
  `status` text DEFAULT 'active' NOT NULL,
  `is_default` integer DEFAULT 0 NOT NULL,
  `created_by` text NOT NULL REFERENCES `users`(`id`),
  `created_at` integer DEFAULT (unixepoch()*1000) NOT NULL,
  `updated_at` integer DEFAULT (unixepoch()*1000) NOT NULL
);
CREATE UNIQUE INDEX `curriculum_framework_org_code_uq` ON `curriculum_frameworks` (`organization_id`,`code`);
CREATE INDEX `curriculum_framework_org_status_idx` ON `curriculum_frameworks` (`organization_id`,`status`);

CREATE TABLE `curriculum_domains` (
  `id` text PRIMARY KEY NOT NULL,
  `organization_id` text NOT NULL REFERENCES `organizations`(`id`) ON DELETE cascade,
  `framework_id` text NOT NULL REFERENCES `curriculum_frameworks`(`id`) ON DELETE cascade,
  `parent_domain_id` text REFERENCES `curriculum_domains`(`id`) ON DELETE set null,
  `subject_id` text REFERENCES `subjects`(`id`) ON DELETE set null,
  `code` text NOT NULL,
  `name` text NOT NULL,
  `description` text,
  `sort_order` integer DEFAULT 1 NOT NULL,
  `status` text DEFAULT 'active' NOT NULL,
  `created_by` text NOT NULL REFERENCES `users`(`id`),
  `created_at` integer DEFAULT (unixepoch()*1000) NOT NULL,
  `updated_at` integer DEFAULT (unixepoch()*1000) NOT NULL
);
CREATE UNIQUE INDEX `curriculum_domain_framework_code_uq` ON `curriculum_domains` (`organization_id`,`framework_id`,`code`);
CREATE INDEX `curriculum_domain_framework_idx` ON `curriculum_domains` (`organization_id`,`framework_id`,`sort_order`);

CREATE TABLE `learning_objectives` (
  `id` text PRIMARY KEY NOT NULL,
  `organization_id` text NOT NULL REFERENCES `organizations`(`id`) ON DELETE cascade,
  `framework_id` text NOT NULL REFERENCES `curriculum_frameworks`(`id`) ON DELETE restrict,
  `domain_id` text REFERENCES `curriculum_domains`(`id`) ON DELETE set null,
  `grade_level_id` text NOT NULL REFERENCES `grade_levels`(`id`) ON DELETE restrict,
  `subject_id` text NOT NULL REFERENCES `subjects`(`id`) ON DELETE restrict,
  `code` text NOT NULL,
  `title` text NOT NULL,
  `description` text,
  `success_criteria` text,
  `cognitive_level` text DEFAULT 'understand' NOT NULL,
  `difficulty` text DEFAULT 'core' NOT NULL,
  `sequence_no` integer DEFAULT 1 NOT NULL,
  `status` text DEFAULT 'draft' NOT NULL,
  `created_by` text NOT NULL REFERENCES `users`(`id`),
  `approved_by` text REFERENCES `users`(`id`) ON DELETE set null,
  `approved_at` integer,
  `created_at` integer DEFAULT (unixepoch()*1000) NOT NULL,
  `updated_at` integer DEFAULT (unixepoch()*1000) NOT NULL
);
CREATE UNIQUE INDEX `learning_objective_org_code_uq` ON `learning_objectives` (`organization_id`,`code`);
CREATE INDEX `learning_objective_scope_idx` ON `learning_objectives` (`organization_id`,`grade_level_id`,`subject_id`,`status`);
CREATE INDEX `learning_objective_framework_idx` ON `learning_objectives` (`organization_id`,`framework_id`,`domain_id`,`sequence_no`);

CREATE TABLE `objective_curriculum_alignments` (
  `id` text PRIMARY KEY NOT NULL,
  `organization_id` text NOT NULL REFERENCES `organizations`(`id`) ON DELETE cascade,
  `objective_id` text NOT NULL REFERENCES `learning_objectives`(`id`) ON DELETE cascade,
  `curriculum_mapping_id` text NOT NULL REFERENCES `curriculum_mappings`(`id`) ON DELETE cascade,
  `term_id` text REFERENCES `academic_terms`(`id`) ON DELETE set null,
  `priority` text DEFAULT 'core' NOT NULL,
  `expected_periods` integer DEFAULT 1 NOT NULL,
  `created_by` text NOT NULL REFERENCES `users`(`id`),
  `created_at` integer DEFAULT (unixepoch()*1000) NOT NULL,
  `updated_at` integer DEFAULT (unixepoch()*1000) NOT NULL
);
CREATE UNIQUE INDEX `objective_alignment_scope_uq` ON `objective_curriculum_alignments` (`organization_id`,`objective_id`,`curriculum_mapping_id`,`term_id`);
CREATE INDEX `objective_alignment_mapping_idx` ON `objective_curriculum_alignments` (`organization_id`,`curriculum_mapping_id`);

PRAGMA optimize;
