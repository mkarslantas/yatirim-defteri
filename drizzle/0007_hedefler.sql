CREATE TABLE `goals` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`name` text NOT NULL,
	`icon` text DEFAULT 'target' NOT NULL,
	`target` text NOT NULL,
	`currency` text NOT NULL,
	`target_date` text NOT NULL,
	`scope` text NOT NULL,
	`basis` text DEFAULT 'all' NOT NULL,
	`share_pct` integer DEFAULT 100 NOT NULL,
	`monthly` text DEFAULT '0' NOT NULL
);
