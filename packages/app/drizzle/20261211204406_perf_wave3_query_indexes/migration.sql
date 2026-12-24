DROP INDEX IF EXISTS `transaction_tags_tag_idx`;--> statement-breakpoint
CREATE INDEX `transaction_tags_tag_idx` ON `transaction_tags` (`tag_id`,`transaction_id`);--> statement-breakpoint
CREATE INDEX `transactions_deleted_external_idx` ON `transactions` (`external_source`,`external_id`) WHERE "transactions"."deleted_at" IS NOT NULL AND "transactions"."external_id" IS NOT NULL;
