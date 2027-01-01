UPDATE transactions
SET operated_at = unixepoch(operated_at, 'unixepoch', '-13 days')
WHERE id BETWEEN 101 AND 303 AND type = 'EXPENSE';

.read shared/long-history.sql
