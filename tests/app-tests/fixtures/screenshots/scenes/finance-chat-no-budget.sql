.read shared/finance-chat.sql

UPDATE budgets SET deleted_at = unixepoch('now');
