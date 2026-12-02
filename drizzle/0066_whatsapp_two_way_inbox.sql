CREATE TABLE `whatsapp_conversations` (
 `id` text PRIMARY KEY NOT NULL,
 `organization_id` text NOT NULL REFERENCES organizations(id) ON DELETE cascade,
 `campus_id` text REFERENCES campuses(id) ON DELETE set null,
 `guardian_id` text REFERENCES guardians(id) ON DELETE set null,
 `phone_number` text NOT NULL,
 `contact_name` text,
 `status` text DEFAULT 'open' NOT NULL CHECK (`status` IN ('open','pending','resolved','closed')),
 `priority` text DEFAULT 'normal' NOT NULL CHECK (`priority` IN ('low','normal','high','urgent')),
 `assigned_user_id` text REFERENCES users(id) ON DELETE set null,
 `unread_count` integer DEFAULT 0 NOT NULL,
 `last_message_at` integer DEFAULT (unixepoch()*1000) NOT NULL,
 `last_inbound_at` integer,
 `resolved_at` integer,
 `resolved_by` text REFERENCES users(id) ON DELETE set null,
 `created_at` integer DEFAULT (unixepoch()*1000) NOT NULL,
 `updated_at` integer DEFAULT (unixepoch()*1000) NOT NULL
);
CREATE UNIQUE INDEX `whatsapp_conversations_phone_uq` ON `whatsapp_conversations` (`organization_id`,`phone_number`);
CREATE INDEX `whatsapp_conversations_work_idx` ON `whatsapp_conversations` (`organization_id`,`campus_id`,`status`,`assigned_user_id`,`last_message_at`);

CREATE TABLE `whatsapp_conversation_entries` (
 `id` text PRIMARY KEY NOT NULL,
 `organization_id` text NOT NULL REFERENCES organizations(id) ON DELETE cascade,
 `conversation_id` text NOT NULL REFERENCES whatsapp_conversations(id) ON DELETE cascade,
 `message_log_id` text REFERENCES whatsapp_message_logs(id) ON DELETE set null,
 `entry_type` text NOT NULL CHECK (`entry_type` IN ('inbound','outbound','internal_note','system')),
 `body` text NOT NULL,
 `author_user_id` text REFERENCES users(id) ON DELETE set null,
 `meta_message_id` text,
 `delivery_status` text,
 `created_at` integer DEFAULT (unixepoch()*1000) NOT NULL
);
CREATE UNIQUE INDEX `whatsapp_conversation_entry_meta_uq` ON `whatsapp_conversation_entries` (`meta_message_id`) WHERE `meta_message_id` IS NOT NULL;
CREATE INDEX `whatsapp_conversation_entries_thread_idx` ON `whatsapp_conversation_entries` (`organization_id`,`conversation_id`,`created_at`);
PRAGMA optimize;
