CREATE TABLE `income_categories` (
 `id` text PRIMARY KEY NOT NULL,
 `organization_id` text NOT NULL REFERENCES `organizations`(`id`) ON DELETE cascade,
 `name` text NOT NULL,
 `code` text NOT NULL,
 `status` text NOT NULL DEFAULT 'active',
 `created_by` text NOT NULL REFERENCES `users`(`id`) ON DELETE restrict,
 `created_at` integer NOT NULL DEFAULT (unixepoch() * 1000),
 `updated_at` integer NOT NULL DEFAULT (unixepoch() * 1000)
);

CREATE UNIQUE INDEX `income_categories_org_code_uq` ON `income_categories` (`organization_id`,`code`);

INSERT INTO `income_categories` (`id`,`organization_id`,`name`,`code`,`created_by`)
SELECT lower(hex(randomblob(16))),o.id,'Asset sale','asset_sale',m.user_id
FROM organizations o JOIN organization_memberships m ON m.organization_id=o.id
WHERE m.user_id=(SELECT min(m2.user_id) FROM organization_memberships m2 WHERE m2.organization_id=o.id);
INSERT INTO `income_categories` (`id`,`organization_id`,`name`,`code`,`created_by`)
SELECT lower(hex(randomblob(16))),o.id,'Canteen sale','canteen_sale',m.user_id FROM organizations o JOIN organization_memberships m ON m.organization_id=o.id WHERE m.user_id=(SELECT min(m2.user_id) FROM organization_memberships m2 WHERE m2.organization_id=o.id);
INSERT INTO `income_categories` (`id`,`organization_id`,`name`,`code`,`created_by`)
SELECT lower(hex(randomblob(16))),o.id,'Rental income','rental_income',m.user_id FROM organizations o JOIN organization_memberships m ON m.organization_id=o.id WHERE m.user_id=(SELECT min(m2.user_id) FROM organization_memberships m2 WHERE m2.organization_id=o.id);
INSERT INTO `income_categories` (`id`,`organization_id`,`name`,`code`,`created_by`)
SELECT lower(hex(randomblob(16))),o.id,'Donation','donation',m.user_id FROM organizations o JOIN organization_memberships m ON m.organization_id=o.id WHERE m.user_id=(SELECT min(m2.user_id) FROM organization_memberships m2 WHERE m2.organization_id=o.id);
INSERT INTO `income_categories` (`id`,`organization_id`,`name`,`code`,`created_by`)
SELECT lower(hex(randomblob(16))),o.id,'Grant','grant',m.user_id FROM organizations o JOIN organization_memberships m ON m.organization_id=o.id WHERE m.user_id=(SELECT min(m2.user_id) FROM organization_memberships m2 WHERE m2.organization_id=o.id);
INSERT INTO `income_categories` (`id`,`organization_id`,`name`,`code`,`created_by`)
SELECT lower(hex(randomblob(16))),o.id,'Refund received','refund',m.user_id FROM organizations o JOIN organization_memberships m ON m.organization_id=o.id WHERE m.user_id=(SELECT min(m2.user_id) FROM organization_memberships m2 WHERE m2.organization_id=o.id);
INSERT INTO `income_categories` (`id`,`organization_id`,`name`,`code`,`created_by`)
SELECT lower(hex(randomblob(16))),o.id,'Other income','other_income',m.user_id FROM organizations o JOIN organization_memberships m ON m.organization_id=o.id WHERE m.user_id=(SELECT min(m2.user_id) FROM organization_memberships m2 WHERE m2.organization_id=o.id);
