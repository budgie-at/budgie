CREATE INDEX `sync_record_record_type_idx` ON `sync_record` (`record_type`);--> statement-breakpoint
CREATE INDEX `sync_record_updated_at_idx` ON `sync_record` (`updated_at`);--> statement-breakpoint
CREATE INDEX `transaction_entries_mcc_category_idx` ON `transaction_entries` (`mcc_category_id`) WHERE "transaction_entries"."deleted_at" IS NULL AND "transaction_entries"."mcc_category_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX `transaction_tags_source_tx_tag_idx` ON `transaction_tags` (`source`,`transaction_id`,`tag_id`);