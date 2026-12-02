ALTER TABLE `learning_resources` ADD COLUMN `collection_id` text;
ALTER TABLE `learning_resources` ADD COLUMN `audience` text DEFAULT 'teachers' NOT NULL;
ALTER TABLE `learning_resources` ADD COLUMN `language` text DEFAULT 'English' NOT NULL;
ALTER TABLE `learning_resources` ADD COLUMN `author_name` text;
ALTER TABLE `learning_resources` ADD COLUMN `version_no` integer DEFAULT 1 NOT NULL;
ALTER TABLE `learning_resources` ADD COLUMN `review_status` text DEFAULT 'draft' NOT NULL;
ALTER TABLE `learning_resources` ADD COLUMN `approved_by` text;
ALTER TABLE `learning_resources` ADD COLUMN `approved_at` integer;
ALTER TABLE `learning_resources` ADD COLUMN `view_count` integer DEFAULT 0 NOT NULL;
ALTER TABLE `learning_resources` ADD COLUMN `download_count` integer DEFAULT 0 NOT NULL;

CREATE TABLE `learning_resource_collections` (
 `id` text PRIMARY KEY NOT NULL,
 `organization_id` text NOT NULL REFERENCES `organizations`(`id`) ON DELETE cascade,
 `parent_collection_id` text REFERENCES `learning_resource_collections`(`id`) ON DELETE set null,
 `name` text NOT NULL,
 `description` text,
 `color` text DEFAULT '#7456ca' NOT NULL,
 `sort_order` integer DEFAULT 1 NOT NULL,
 `status` text DEFAULT 'active' NOT NULL,
 `created_by` text NOT NULL REFERENCES `users`(`id`),
 `created_at` integer DEFAULT (unixepoch()*1000) NOT NULL,
 `updated_at` integer DEFAULT (unixepoch()*1000) NOT NULL
);
CREATE UNIQUE INDEX `resource_collection_org_name_uq` ON `learning_resource_collections` (`organization_id`,`parent_collection_id`,`name`);
CREATE INDEX `resource_collection_org_status_idx` ON `learning_resource_collections` (`organization_id`,`status`,`sort_order`);

CREATE TABLE `learning_resource_tags` (
 `id` text PRIMARY KEY NOT NULL,
 `organization_id` text NOT NULL REFERENCES `organizations`(`id`) ON DELETE cascade,
 `name` text NOT NULL,
 `color` text DEFAULT '#a78bfa' NOT NULL,
 `created_at` integer DEFAULT (unixepoch()*1000) NOT NULL
);
CREATE UNIQUE INDEX `resource_tag_org_name_uq` ON `learning_resource_tags` (`organization_id`,`name`);

CREATE TABLE `learning_resource_tag_links` (
 `organization_id` text NOT NULL REFERENCES `organizations`(`id`) ON DELETE cascade,
 `resource_id` text NOT NULL REFERENCES `learning_resources`(`id`) ON DELETE cascade,
 `tag_id` text NOT NULL REFERENCES `learning_resource_tags`(`id`) ON DELETE cascade,
 PRIMARY KEY (`organization_id`,`resource_id`,`tag_id`)
);

CREATE TABLE `learning_resource_versions` (
 `id` text PRIMARY KEY NOT NULL,
 `organization_id` text NOT NULL REFERENCES `organizations`(`id`) ON DELETE cascade,
 `resource_id` text NOT NULL REFERENCES `learning_resources`(`id`) ON DELETE cascade,
 `version_no` integer NOT NULL,
 `title` text NOT NULL,
 `description` text,
 `external_url` text,
 `asset_id` text REFERENCES `storage_assets`(`id`) ON DELETE set null,
 `change_notes` text,
 `created_by` text NOT NULL REFERENCES `users`(`id`),
 `created_at` integer DEFAULT (unixepoch()*1000) NOT NULL
);
CREATE UNIQUE INDEX `resource_version_uq` ON `learning_resource_versions` (`organization_id`,`resource_id`,`version_no`);

CREATE TABLE `learning_resource_favorites` (
 `organization_id` text NOT NULL REFERENCES `organizations`(`id`) ON DELETE cascade,
 `resource_id` text NOT NULL REFERENCES `learning_resources`(`id`) ON DELETE cascade,
 `user_id` text NOT NULL REFERENCES `users`(`id`) ON DELETE cascade,
 `created_at` integer DEFAULT (unixepoch()*1000) NOT NULL,
 PRIMARY KEY (`organization_id`,`resource_id`,`user_id`)
);

CREATE INDEX `learning_resource_collection_idx` ON `learning_resources` (`organization_id`,`collection_id`,`status`);
CREATE INDEX `learning_resource_review_idx` ON `learning_resources` (`organization_id`,`review_status`,`updated_at`);
PRAGMA optimize;
