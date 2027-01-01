UPDATE transactions
SET operated_at = unixepoch(operated_at, 'unixepoch', '-13 days')
WHERE id BETWEEN 101 AND 303
  AND type = 'EXPENSE'
  AND operated_at < unixepoch(date('now'));

.read shared/long-history.sql
