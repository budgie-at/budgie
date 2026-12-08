-- Adds a manual brokerage holding 10 BGTX bought 45 days ago at 200, before the 2:1 split the e2e fake market reports 30 days ago.

CREATE TEMP TABLE overlay_locale AS
SELECT
    settings.language AS language,
    (SELECT instrument_id FROM accounts WHERE id = 1) AS instrument_id
FROM settings;

DELETE FROM transaction_entries WHERE transaction_id BETWEEN 2800 AND 2899;
DELETE FROM transactions WHERE id BETWEEN 2800 AND 2899;
DELETE FROM account_balances WHERE account_id BETWEEN 80 AND 81;
DELETE FROM accounts WHERE id BETWEEN 80 AND 81;
DELETE FROM bank_integrations WHERE id = 80;
DELETE FROM exchange_rates WHERE base_instrument_id = 800 OR quote_instrument_id = 800;
DELETE FROM instruments WHERE id = 800;

INSERT INTO instruments (id, type, code, name, symbol, price_provider, provider_instrument_id)
VALUES (800, 'EQUITY', 'YAHOO:BGTX', 'Budgie Example Holdings', 'BGTX', 'YAHOO', 'BGTX');

INSERT INTO exchange_rates (created_at, updated_at, source, base_instrument_id, quote_instrument_id, rate)
SELECT unixepoch('now') - 900, unixepoch('now') - 900, 'yahoo.com', 800, overlay_locale.instrument_id, 120.0 FROM overlay_locale
UNION ALL
SELECT unixepoch('now') - 900, unixepoch('now') - 900, 'yahoo.com', overlay_locale.instrument_id, 800, 1.0 / 120.0 FROM overlay_locale;

INSERT INTO bank_integrations (id, created_at, updated_at, provider, token)
VALUES (80, unixepoch('now') - 60 * 86400, unixepoch('now') - 60 * 86400, 'MANUAL', 'showcase-brokerage');

INSERT INTO accounts (
    id, created_at, updated_at, icon, "order", title, title_search, type, nature, debt_type,
    instrument_id, target_balance, include_in_net_worth, is_active, external_source, integration_id
)
SELECT
    80,
    unixepoch('now') - 60 * 86400,
    unixepoch('now') - 60 * 86400,
    'ChartLine',
    80,
    CASE overlay_locale.language
        WHEN 'fr' THEN 'Courtage Budgie'
        WHEN 'de' THEN 'Budgie Depot'
        WHEN 'es' THEN 'Broker Budgie'
        WHEN 'uk' THEN 'Budgie Broker'
        ELSE 'Budgie Brokerage'
    END,
    lower(CASE overlay_locale.language
        WHEN 'fr' THEN 'Courtage Budgie'
        WHEN 'de' THEN 'Budgie Depot'
        WHEN 'es' THEN 'Broker Budgie'
        WHEN 'uk' THEN 'Budgie Broker'
        ELSE 'Budgie Brokerage'
    END),
    'STOCKS',
    'ASSET',
    'LENT',
    overlay_locale.instrument_id,
    0,
    1,
    1,
    'MANUAL',
    80
FROM overlay_locale
UNION ALL
SELECT
    81,
    unixepoch('now') - 60 * 86400,
    unixepoch('now') - 45 * 86400,
    'ChartLine',
    81,
    'Budgie Example Holdings',
    'budgie example holdings',
    'STOCKS',
    'ASSET',
    'LENT',
    800,
    0,
    1,
    1,
    'MANUAL',
    80
FROM overlay_locale;

INSERT INTO transactions (id, created_at, updated_at, type, title, operated_at, comment, from_account_id, to_account_id, exchange_rate, external_source, needs_embedding)
SELECT
    2800,
    unixepoch(date('now')) - 45 * 86400 + 900 * 60 - 1,
    unixepoch(date('now')) - 45 * 86400 + 900 * 60 - 1,
    'ADJUSTMENT',
    CASE overlay_locale.language
        WHEN 'fr' THEN 'Dépôt'
        WHEN 'de' THEN 'Einzahlung'
        WHEN 'es' THEN 'Depósito'
        WHEN 'uk' THEN 'Поповнення'
        ELSE 'Deposit'
    END,
    unixepoch(date('now')) - 45 * 86400 + 900 * 60 - 1,
    '',
    NULL,
    80,
    1.0,
    'BROKERAGE_FUNDING',
    0
FROM overlay_locale
UNION ALL
SELECT
    2801,
    unixepoch(date('now')) - 45 * 86400 + 900 * 60,
    unixepoch(date('now')) - 45 * 86400 + 900 * 60,
    'TRANSFER',
    'BGTX',
    unixepoch(date('now')) - 45 * 86400 + 900 * 60,
    '',
    80,
    81,
    1.0,
    'MANUAL',
    0
FROM overlay_locale;

INSERT INTO transaction_entries (
    id, created_at, updated_at, type, account_id, category_id, transaction_id, amount, exchange_rate,
    category_source, kind, base_instrument_id, base_exchange_rate, base_amount, quoted_instrument_id, quoted_unit_price
)
SELECT
    28000, unixepoch(date('now')) - 45 * 86400 + 900 * 60 - 1, unixepoch(date('now')) - 45 * 86400 + 900 * 60 - 1,
    'DEBIT', 80, NULL, 2800, 2000000000, 1.0, 'USER', 'PRIMARY', NULL, NULL, NULL, NULL, NULL
UNION ALL
SELECT
    28010, unixepoch(date('now')) - 45 * 86400 + 900 * 60, unixepoch(date('now')) - 45 * 86400 + 900 * 60,
    'CREDIT', 80, NULL, 2801, 2000000000, 1.0, 'USER', 'PRIMARY', NULL, NULL, NULL, NULL, NULL
UNION ALL
SELECT
    28011, unixepoch(date('now')) - 45 * 86400 + 900 * 60, unixepoch(date('now')) - 45 * 86400 + 900 * 60,
    'DEBIT', 81, NULL, 2801, 10000000, 1.0, 'USER', 'PRIMARY',
    overlay_locale.instrument_id, 200.0, 2000000000, overlay_locale.instrument_id, 200000000
FROM overlay_locale;

INSERT INTO account_balances (id, created_at, updated_at, account_id, amount)
VALUES
    (180, unixepoch('now') - 60 * 86400, unixepoch('now') - 45 * 86400, 80, 0),
    (181, unixepoch('now') - 60 * 86400, unixepoch('now') - 45 * 86400, 81, 10000000);

DROP TABLE overlay_locale;
