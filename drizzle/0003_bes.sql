CREATE TABLE `bes_contracts` (
	`account_id` text PRIMARY KEY NOT NULL,
	`start_date` text NOT NULL,
	`birth_year` integer,
	`monthly_amount` text,
	`contract_no` text,
	`imported_through` text,
	`note` text,
	FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE no action
);
