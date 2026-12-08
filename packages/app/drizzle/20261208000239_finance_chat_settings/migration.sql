ALTER TABLE `settings` ADD `is_ai_chat_enabled` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `settings` ADD `ai_language_model` text DEFAULT 'QWEN_1_7B' NOT NULL;--> statement-breakpoint
ALTER TABLE `settings` ADD `is_finance_chat_model_notice_dismissed` integer DEFAULT false NOT NULL;