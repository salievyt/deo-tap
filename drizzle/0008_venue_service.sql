-- Venue service: zones, tables, visits, staff, shifts, calls, order items, push.
-- Additive only: no existing table or column is changed. Waiters live in
-- venue_staff (not memberships), so existing cabinet queries never see them.
CREATE TABLE `venue_state` (
	`organization_id` integer PRIMARY KEY NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`menu_id` integer,
	`settings_json` text DEFAULT '{}' NOT NULL,
	`maintained_at` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`menu_id`) REFERENCES `menus`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE TABLE `venue_zones` (
	`id` integer PRIMARY KEY NOT NULL,
	`organization_id` integer NOT NULL,
	`name` text NOT NULL,
	`position` integer DEFAULT 0 NOT NULL,
	`active` integer DEFAULT 1 NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "venue_zone_active" CHECK(`active` IN (0,1))
);
--> statement-breakpoint
CREATE INDEX `venue_zones_org_idx` ON `venue_zones` (`organization_id`,`position`);--> statement-breakpoint
CREATE TABLE `venue_tables` (
	`id` integer PRIMARY KEY NOT NULL,
	`organization_id` integer NOT NULL,
	`zone_id` integer NOT NULL,
	`name` text NOT NULL,
	`position` integer DEFAULT 0 NOT NULL,
	`active` integer DEFAULT 1 NOT NULL,
	`public_token` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`zone_id`) REFERENCES `venue_zones`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "venue_table_active" CHECK(`active` IN (0,1))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `venue_tables_token_unique` ON `venue_tables` (`public_token`);--> statement-breakpoint
CREATE INDEX `venue_tables_org_idx` ON `venue_tables` (`organization_id`,`zone_id`,`position`);--> statement-breakpoint
CREATE TABLE `venue_staff` (
	`organization_id` integer NOT NULL,
	`user_id` text NOT NULL,
	`role` text NOT NULL,
	`status` text DEFAULT 'active' NOT NULL,
	`display_name` text DEFAULT '' NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	PRIMARY KEY(`organization_id`, `user_id`),
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "venue_staff_role" CHECK(`role` IN ('waiter','manager')),
	CONSTRAINT "venue_staff_status" CHECK(`status` IN ('active','disabled'))
);
--> statement-breakpoint
CREATE INDEX `venue_staff_user_idx` ON `venue_staff` (`user_id`);--> statement-breakpoint
CREATE TABLE `venue_staff_zones` (
	`organization_id` integer NOT NULL,
	`user_id` text NOT NULL,
	`zone_id` integer NOT NULL,
	PRIMARY KEY(`user_id`, `zone_id`),
	FOREIGN KEY (`organization_id`,`user_id`) REFERENCES `venue_staff`(`organization_id`,`user_id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`zone_id`) REFERENCES `venue_zones`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `venue_staff_zones_zone_idx` ON `venue_staff_zones` (`zone_id`);--> statement-breakpoint
CREATE TABLE `venue_invitations` (
	`id` integer PRIMARY KEY NOT NULL,
	`organization_id` integer NOT NULL,
	`token_hash` text NOT NULL,
	`role` text NOT NULL,
	`display_name` text DEFAULT '' NOT NULL,
	`zone_ids_json` text DEFAULT '[]' NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`created_by` text,
	`accepted_by` text,
	`created_at` text NOT NULL,
	`expires_at` text NOT NULL,
	`accepted_at` text,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`accepted_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "venue_invitation_role" CHECK(`role` IN ('waiter','manager')),
	CONSTRAINT "venue_invitation_status" CHECK(`status` IN ('pending','accepted','revoked'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `venue_invitations_token_unique` ON `venue_invitations` (`token_hash`);--> statement-breakpoint
CREATE INDEX `venue_invitations_org_idx` ON `venue_invitations` (`organization_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `venue_shifts` (
	`id` integer PRIMARY KEY NOT NULL,
	`organization_id` integer NOT NULL,
	`user_id` text NOT NULL,
	`started_at` text NOT NULL,
	`ended_at` text,
	`end_reason` text,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `venue_shifts_open_unique` ON `venue_shifts` (`organization_id`,`user_id`) WHERE `ended_at` IS NULL;--> statement-breakpoint
CREATE INDEX `venue_shifts_org_idx` ON `venue_shifts` (`organization_id`,`started_at`);--> statement-breakpoint
CREATE TABLE `venue_visits` (
	`id` integer PRIMARY KEY NOT NULL,
	`organization_id` integer NOT NULL,
	`table_id` integer NOT NULL,
	`zone_id` integer NOT NULL,
	`status` text DEFAULT 'waiting' NOT NULL,
	`waiter_id` text,
	`guest_count` integer,
	`opened_at` text NOT NULL,
	`claimed_at` text,
	`closed_at` text,
	`closed_by` text,
	`close_reason` text,
	`last_activity_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`table_id`) REFERENCES `venue_tables`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`waiter_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "venue_visit_status" CHECK(`status` IN ('waiting','serving','closed','abandoned')),
	CONSTRAINT "venue_visit_open_shape" CHECK((`status` IN ('waiting','serving') AND `closed_at` IS NULL) OR (`status` IN ('closed','abandoned') AND `closed_at` IS NOT NULL)),
	CONSTRAINT "venue_visit_waiter_shape" CHECK(`status` != 'serving' OR `waiter_id` IS NOT NULL),
	CONSTRAINT "venue_visit_guests" CHECK(`guest_count` IS NULL OR (`guest_count` BETWEEN 1 AND 50))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `venue_visits_open_unique` ON `venue_visits` (`table_id`) WHERE `closed_at` IS NULL;--> statement-breakpoint
CREATE INDEX `venue_visits_org_open_idx` ON `venue_visits` (`organization_id`,`closed_at`);--> statement-breakpoint
CREATE INDEX `venue_visits_org_time_idx` ON `venue_visits` (`organization_id`,`opened_at`);--> statement-breakpoint
CREATE TABLE `venue_guest_tokens` (
	`token_hash` text PRIMARY KEY NOT NULL,
	`visit_id` integer NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`visit_id`) REFERENCES `venue_visits`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `venue_guest_tokens_visit_idx` ON `venue_guest_tokens` (`visit_id`);--> statement-breakpoint
CREATE TABLE `venue_call_types` (
	`id` integer PRIMARY KEY NOT NULL,
	`organization_id` integer NOT NULL,
	`kind` text DEFAULT 'custom' NOT NULL,
	`name` text NOT NULL,
	`icon` text DEFAULT 'bell' NOT NULL,
	`position` integer DEFAULT 0 NOT NULL,
	`active` integer DEFAULT 1 NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "venue_call_type_kind" CHECK(`kind` IN ('waiter','bill','custom')),
	CONSTRAINT "venue_call_type_active" CHECK(`active` IN (0,1))
);
--> statement-breakpoint
CREATE INDEX `venue_call_types_org_idx` ON `venue_call_types` (`organization_id`,`position`);--> statement-breakpoint
CREATE TABLE `venue_calls` (
	`id` integer PRIMARY KEY NOT NULL,
	`organization_id` integer NOT NULL,
	`visit_id` integer NOT NULL,
	`call_type_id` integer NOT NULL,
	`status` text DEFAULT 'sent' NOT NULL,
	`created_at` text NOT NULL,
	`accepted_at` text,
	`accepted_by` text,
	`done_at` text,
	`done_by` text,
	`cancelled_at` text,
	`cancel_reason` text,
	`notified_at` text NOT NULL,
	`notify_count` integer DEFAULT 1 NOT NULL,
	`escalated_at` text,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`visit_id`) REFERENCES `venue_visits`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`call_type_id`) REFERENCES `venue_call_types`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "venue_call_status" CHECK(`status` IN ('sent','accepted','done','cancelled'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `venue_calls_active_unique` ON `venue_calls` (`visit_id`,`call_type_id`) WHERE `status` IN ('sent','accepted');--> statement-breakpoint
CREATE INDEX `venue_calls_org_status_idx` ON `venue_calls` (`organization_id`,`status`,`created_at`);--> statement-breakpoint
CREATE INDEX `venue_calls_visit_idx` ON `venue_calls` (`visit_id`);--> statement-breakpoint
CREATE TABLE `venue_order_items` (
	`id` integer PRIMARY KEY NOT NULL,
	`organization_id` integer NOT NULL,
	`visit_id` integer NOT NULL,
	`menu_id` integer,
	`item_ref` text NOT NULL,
	`title` text NOT NULL,
	`unit_price_cents` integer NOT NULL,
	`quantity` integer NOT NULL,
	`currency` text DEFAULT 'KGS' NOT NULL,
	`status` text DEFAULT 'active' NOT NULL,
	`created_by` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`voided_at` text,
	`voided_by` text,
	`void_reason` text,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`visit_id`) REFERENCES `venue_visits`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`menu_id`) REFERENCES `menus`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "venue_item_price" CHECK(`unit_price_cents` >= 0),
	CONSTRAINT "venue_item_quantity" CHECK(`quantity` BETWEEN 1 AND 99),
	CONSTRAINT "venue_item_status" CHECK(`status` IN ('active','void'))
);
--> statement-breakpoint
CREATE INDEX `venue_order_items_visit_idx` ON `venue_order_items` (`visit_id`);--> statement-breakpoint
CREATE INDEX `venue_order_items_org_idx` ON `venue_order_items` (`organization_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `venue_events` (
	`id` integer PRIMARY KEY NOT NULL,
	`organization_id` integer NOT NULL,
	`visit_id` integer,
	`kind` text NOT NULL,
	`actor_id` text,
	`data_json` text DEFAULT '{}' NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`visit_id`) REFERENCES `venue_visits`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`actor_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `venue_events_org_time_idx` ON `venue_events` (`organization_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `venue_events_visit_idx` ON `venue_events` (`visit_id`);--> statement-breakpoint
CREATE TABLE `venue_push_subscriptions` (
	`id` integer PRIMARY KEY NOT NULL,
	`organization_id` integer NOT NULL,
	`user_id` text NOT NULL,
	`endpoint` text NOT NULL,
	`p256dh` text NOT NULL,
	`auth` text NOT NULL,
	`created_at` text NOT NULL,
	`last_success_at` text,
	`failures` integer DEFAULT 0 NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `venue_push_endpoint_unique` ON `venue_push_subscriptions` (`organization_id`,`endpoint`);--> statement-breakpoint
CREATE INDEX `venue_push_user_idx` ON `venue_push_subscriptions` (`organization_id`,`user_id`);
