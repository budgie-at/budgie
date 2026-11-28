ALTER TABLE `settings` ADD `is_ai_chat_enabled` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `settings` ADD `finance_chat_model` text DEFAULT 'QWEN_1_7B' NOT NULL;