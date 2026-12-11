CREATE TABLE `ui_theme` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch()) NOT NULL,
	`deleted_at` integer,
	`name` text NOT NULL,
	`base_preset_key` text NOT NULL,
	`mode` text NOT NULL,
	`palette` text NOT NULL
);
--> statement-breakpoint
ALTER TABLE `settings` ADD `active_theme_key` text DEFAULT 'DEFAULT_SYSTEM' NOT NULL;--> statement-breakpoint
ALTER TABLE `settings` ADD `active_custom_theme_id` integer REFERENCES ui_theme(id) ON DELETE SET NULL;