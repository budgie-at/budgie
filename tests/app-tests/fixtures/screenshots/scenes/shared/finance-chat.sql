UPDATE settings SET is_ai_voice_input_enabled = 0;
UPDATE budgets SET period_start_day = 1 WHERE id = 1;

UPDATE transactions
SET operated_at = unixepoch(operated_at, 'unixepoch', '-13 days')
WHERE id BETWEEN 101 AND 303
  AND type = 'EXPENSE'
  AND operated_at < unixepoch(date('now', '-2 days'));

.read spending-analytics.sql
.read shared/budget-healthy.sql
