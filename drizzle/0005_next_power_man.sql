CREATE TABLE `plan_events` (
	`id` text PRIMARY KEY NOT NULL,
	`plan_id` text NOT NULL,
	`actor_id` text NOT NULL,
	`before_json` text,
	`after_json` text NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`actor_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE restrict
);
--> statement-breakpoint
CREATE INDEX `plan_events_time_idx` ON `plan_events` (`plan_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `subscription_plans` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`monthly_price_cents` integer,
	`enabled` integer DEFAULT 1 NOT NULL,
	`features_json` text NOT NULL,
	`limits_json` text NOT NULL,
	`updated_at` text NOT NULL,
	CONSTRAINT "plan_price_nonnegative" CHECK("subscription_plans"."monthly_price_cents" IS NULL OR "subscription_plans"."monthly_price_cents" >= 0),
	CONSTRAINT "plan_enabled_boolean" CHECK("subscription_plans"."enabled" IN (0,1))
);
--> statement-breakpoint
ALTER TABLE `subscriptions` ADD `feature_overrides_json` text;