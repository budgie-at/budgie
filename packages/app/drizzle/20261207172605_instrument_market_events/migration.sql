CREATE TABLE `instrument_market_events` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch()) NOT NULL,
	`deleted_at` integer,
	`instrument_id` integer NOT NULL,
	`type` text NOT NULL,
	`event_date` text NOT NULL,
	`value` real NOT NULL,
	`source` text NOT NULL,
	CONSTRAINT `fk_instrument_market_events_instrument_id_instruments_id_fk` FOREIGN KEY (`instrument_id`) REFERENCES `instruments`(`id`) ON DELETE CASCADE,
	CONSTRAINT `instrument_market_events_instrument_id_type_event_date_unique` UNIQUE(`instrument_id`,`type`,`event_date`)
);
--> statement-breakpoint
ALTER TABLE `instrument_daily_market_prices` ADD `adjusted_price` real;--> statement-breakpoint
ALTER TABLE `instrument_market_data_jobs` ADD `is_refetch` integer DEFAULT false NOT NULL;