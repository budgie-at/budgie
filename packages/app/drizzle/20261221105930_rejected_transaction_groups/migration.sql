CREATE TABLE `transaction_rejected_groups` (
	`sync_id` text,
	`sync_zone` text DEFAULT 'personal' NOT NULL,
	`transaction_id` integer NOT NULL,
	`member_sync_ids` text NOT NULL,
	`transfer_member_sync_ids` text NOT NULL,
	CONSTRAINT `transaction_rejected_groups_pk` PRIMARY KEY(`transaction_id`, `member_sync_ids`),
	CONSTRAINT `fk_transaction_rejected_groups_transaction_id_transactions_id_fk` FOREIGN KEY (`transaction_id`) REFERENCES `transactions`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE UNIQUE INDEX `transaction_rejected_groups_sync_identity_unq` ON `transaction_rejected_groups` (`sync_zone`,`sync_id`);
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS `transaction_rejected_groups_sync_outbox_insert` AFTER INSERT ON `transaction_rejected_groups`
WHEN NEW.sync_id IS NOT NULL AND COALESCE((SELECT is_applying FROM sync_apply_state WHERE id = 1), 0) = 0
BEGIN
    INSERT INTO sync_outbox (record_type, sync_zone, sync_id, operation, changed_columns)
    SELECT 'Transaction', parent.sync_zone, parent.sync_id, 'SAVE', '["transaction_rejected_groups"]'
    FROM `transactions` AS parent
    WHERE parent.id = NEW."transaction_id" AND parent.sync_id IS NOT NULL
    ON CONFLICT (sync_zone, sync_id) DO UPDATE SET
        operation = excluded.operation,
        changed_columns = CASE WHEN excluded.operation = 'DELETE' THEN '[]' ELSE (
            SELECT json_group_array(value) FROM (
                SELECT value FROM json_each(sync_outbox.changed_columns)
                UNION
                SELECT value FROM json_each(excluded.changed_columns)
                ORDER BY value
            )
        ) END,
        sync_revision = sync_outbox.sync_revision + 1;
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS `transaction_rejected_groups_sync_outbox_update` AFTER UPDATE ON `transaction_rejected_groups`
WHEN NEW.sync_id IS NOT NULL AND COALESCE((SELECT is_applying FROM sync_apply_state WHERE id = 1), 0) = 0
BEGIN
    INSERT INTO sync_outbox (record_type, sync_zone, sync_id, operation, changed_columns)
    SELECT 'Transaction', parent.sync_zone, parent.sync_id, 'SAVE', '["transaction_rejected_groups"]'
    FROM `transactions` AS parent
    WHERE parent.id = NEW."transaction_id" AND parent.sync_id IS NOT NULL
    ON CONFLICT (sync_zone, sync_id) DO UPDATE SET
        operation = excluded.operation,
        changed_columns = CASE WHEN excluded.operation = 'DELETE' THEN '[]' ELSE (
            SELECT json_group_array(value) FROM (
                SELECT value FROM json_each(sync_outbox.changed_columns)
                UNION
                SELECT value FROM json_each(excluded.changed_columns)
                ORDER BY value
            )
        ) END,
        sync_revision = sync_outbox.sync_revision + 1;
    INSERT INTO sync_outbox (record_type, sync_zone, sync_id, operation, changed_columns)
    SELECT 'Transaction', parent.sync_zone, parent.sync_id, 'SAVE', '["transaction_rejected_groups"]'
    FROM `transactions` AS parent
    WHERE parent.id = OLD."transaction_id" AND parent.sync_id IS NOT NULL AND OLD."transaction_id" IS NOT NEW."transaction_id"
    ON CONFLICT (sync_zone, sync_id) DO UPDATE SET
        operation = excluded.operation,
        changed_columns = CASE WHEN excluded.operation = 'DELETE' THEN '[]' ELSE (
            SELECT json_group_array(value) FROM (
                SELECT value FROM json_each(sync_outbox.changed_columns)
                UNION
                SELECT value FROM json_each(excluded.changed_columns)
                ORDER BY value
            )
        ) END,
        sync_revision = sync_outbox.sync_revision + 1;
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS `transaction_rejected_groups_sync_outbox_delete` AFTER DELETE ON `transaction_rejected_groups`
WHEN OLD.sync_id IS NOT NULL AND COALESCE((SELECT is_applying FROM sync_apply_state WHERE id = 1), 0) = 0
BEGIN
    INSERT INTO sync_outbox (record_type, sync_zone, sync_id, operation, changed_columns)
    SELECT 'Transaction', parent.sync_zone, parent.sync_id, 'SAVE', '["transaction_rejected_groups"]'
    FROM `transactions` AS parent
    WHERE parent.id = OLD."transaction_id" AND parent.sync_id IS NOT NULL
    ON CONFLICT (sync_zone, sync_id) DO UPDATE SET
        operation = excluded.operation,
        changed_columns = CASE WHEN excluded.operation = 'DELETE' THEN '[]' ELSE (
            SELECT json_group_array(value) FROM (
                SELECT value FROM json_each(sync_outbox.changed_columns)
                UNION
                SELECT value FROM json_each(excluded.changed_columns)
                ORDER BY value
            )
        ) END,
        sync_revision = sync_outbox.sync_revision + 1;
END;
