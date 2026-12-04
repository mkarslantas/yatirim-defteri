CREATE TABLE `account_owners` (
	`account_id` text NOT NULL,
	`owner_id` text NOT NULL,
	`share_bp` integer NOT NULL,
	`effective_from` text NOT NULL,
	PRIMARY KEY(`account_id`, `owner_id`, `effective_from`),
	FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`owner_id`) REFERENCES `owners`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `account_snapshots` (
	`date` text NOT NULL,
	`account_id` text NOT NULL,
	`value_native` text NOT NULL,
	`currency` text NOT NULL,
	`cash_native` text NOT NULL,
	`net_external_flow_native` text NOT NULL,
	`opening_added_native` text NOT NULL,
	`fx_rate` text,
	`fx_date` text,
	`stale_price` integer DEFAULT false NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	PRIMARY KEY(`date`, `account_id`),
	FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `accounts` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`kind` text NOT NULL,
	`currency` text NOT NULL,
	`institution` text,
	`opened_at` text NOT NULL,
	`closed_at` text,
	`archived` integer DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE `ai_usage` (
	`date` text NOT NULL,
	`feature` text NOT NULL,
	`count` integer DEFAULT 0 NOT NULL,
	PRIMARY KEY(`date`, `feature`)
);
--> statement-breakpoint
CREATE TABLE `analyses` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`scope` text NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`health_score` integer,
	`payload_json` text NOT NULL,
	`narrative_md` text,
	`label` text
);
--> statement-breakpoint
CREATE TABLE `app_settings` (
	`key` text PRIMARY KEY NOT NULL,
	`value` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `audit_log` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`table_name` text NOT NULL,
	`row_id` text NOT NULL,
	`action` text NOT NULL,
	`before_json` text,
	`after_json` text,
	`source` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `benchmarks` (
	`date` text PRIMARY KEY NOT NULL,
	`spx_close` text,
	`ndx_close` text,
	`ixic_close` text,
	`xau_usd` text,
	`usdtry` text
);
--> statement-breakpoint
CREATE TABLE `cache` (
	`key` text PRIMARY KEY NOT NULL,
	`value_json` text NOT NULL,
	`expires_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `cash_movements` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`account_id` text NOT NULL,
	`date` text NOT NULL,
	`seq` integer DEFAULT 0 NOT NULL,
	`type` text NOT NULL,
	`amount` text NOT NULL,
	`currency` text NOT NULL,
	`transfer_group_id` text,
	`ticker` text,
	`note` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `cash_account_date` ON `cash_movements` (`account_id`,`date`);--> statement-breakpoint
CREATE TABLE `corporate_actions` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`date` text NOT NULL,
	`ticker` text NOT NULL,
	`kind` text NOT NULL,
	`ratio` text,
	`new_ticker` text,
	`note` text
);
--> statement-breakpoint
CREATE TABLE `decisions` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`owner_id` text NOT NULL,
	`date` text NOT NULL,
	`ticker` text NOT NULL,
	`kind` text NOT NULL,
	`price_at_decision` text NOT NULL,
	`reason` text,
	`measured_at` text,
	`price_after_30d` text,
	`outcome` text,
	FOREIGN KEY (`owner_id`) REFERENCES `owners`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `deposits` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`account_id` text NOT NULL,
	`principal` text NOT NULL,
	`currency` text NOT NULL,
	`rate_annual` text NOT NULL,
	`withholding_rate` text NOT NULL,
	`day_count` integer DEFAULT 365 NOT NULL,
	`start_date` text NOT NULL,
	`maturity_date` text NOT NULL,
	`auto_renew` integer DEFAULT false NOT NULL,
	`status` text DEFAULT 'ACTIVE' NOT NULL,
	`is_opening` integer DEFAULT false NOT NULL,
	`renewed_from_id` integer,
	`broken_date` text,
	`broken_amount` text,
	`note` text,
	FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `exit_plans` (
	`owner_id` text NOT NULL,
	`ticker` text NOT NULL,
	`stop` text,
	`target` text,
	`note` text,
	PRIMARY KEY(`owner_id`, `ticker`),
	FOREIGN KEY (`owner_id`) REFERENCES `owners`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `fund_prices` (
	`fund_code` text NOT NULL,
	`date` text NOT NULL,
	`price` text NOT NULL,
	`source` text NOT NULL,
	PRIMARY KEY(`fund_code`, `date`)
);
--> statement-breakpoint
CREATE TABLE `fx_rates` (
	`pair` text NOT NULL,
	`date` text NOT NULL,
	`rate` text NOT NULL,
	PRIMARY KEY(`pair`, `date`)
);
--> statement-breakpoint
CREATE TABLE `gold_price_overrides` (
	`unit` text NOT NULL,
	`date` text NOT NULL,
	`price_try` text NOT NULL,
	PRIMARY KEY(`unit`, `date`)
);
--> statement-breakpoint
CREATE TABLE `instruments` (
	`ticker` text PRIMARY KEY NOT NULL,
	`asset_class` text NOT NULL,
	`currency` text NOT NULL,
	`name` text,
	`sector` text,
	`industry` text,
	`exchange` text,
	`theme_id` text,
	`tag` text
);
--> statement-breakpoint
CREATE TABLE `news_digests` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`date` text NOT NULL,
	`payload_json` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `notifications` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`kind` text NOT NULL,
	`title` text NOT NULL,
	`body` text,
	`read` integer DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE `option_trades` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`account_id` text NOT NULL,
	`date` text NOT NULL,
	`underlying` text NOT NULL,
	`right` text NOT NULL,
	`side` text NOT NULL,
	`strike` text NOT NULL,
	`expiry` text NOT NULL,
	`contracts` text NOT NULL,
	`premium` text NOT NULL,
	`note` text,
	`pocket_id` text DEFAULT 'P5' NOT NULL,
	FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `owners` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`short` text NOT NULL,
	`color` text NOT NULL,
	`sort` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE `pockets` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`sort` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE `porttech_reports` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`date` text NOT NULL,
	`payload_json` text NOT NULL,
	`narrative_json` text,
	`html` text
);
--> statement-breakpoint
CREATE TABLE `price_bars` (
	`ticker` text NOT NULL,
	`date` text NOT NULL,
	`open` text,
	`high` text,
	`low` text,
	`close` text NOT NULL,
	`adj_close` text,
	`volume` text,
	PRIMARY KEY(`ticker`, `date`)
);
--> statement-breakpoint
CREATE TABLE `rules` (
	`scope` text NOT NULL,
	`key` text NOT NULL,
	`value` text,
	`enabled` integer DEFAULT true NOT NULL,
	PRIMARY KEY(`scope`, `key`)
);
--> statement-breakpoint
CREATE TABLE `sector_overrides` (
	`ticker` text PRIMARY KEY NOT NULL,
	`sector` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `themes` (
	`id` text PRIMARY KEY NOT NULL,
	`label` text NOT NULL,
	`color` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `transactions` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`account_id` text NOT NULL,
	`date` text NOT NULL,
	`seq` integer NOT NULL,
	`ticker` text NOT NULL,
	`type` text NOT NULL,
	`qty` text NOT NULL,
	`price` text NOT NULL,
	`fee` text DEFAULT '0' NOT NULL,
	`pocket_id` text NOT NULL,
	`note` text,
	`orig_acq_date` text,
	`orig_cost` text,
	`import_hash` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`pocket_id`) REFERENCES `pockets`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `tx_account_date` ON `transactions` (`account_id`,`date`,`seq`);--> statement-breakpoint
CREATE UNIQUE INDEX `tx_import_hash` ON `transactions` (`import_hash`);--> statement-breakpoint
CREATE TABLE `watchlist` (
	`ticker` text PRIMARY KEY NOT NULL,
	`added_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL
);
