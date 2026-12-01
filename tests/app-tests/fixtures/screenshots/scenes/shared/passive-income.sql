-- Adds a year of weekly Binance Earn and staking rewards on the crypto wallets and monthly Inzhur dividends, which the app's launch repair tags as yield.

CREATE TEMP TABLE overlay_locale AS
SELECT
    settings.language AS language,
    (SELECT instrument_id FROM accounts WHERE id = 1) AS instrument_id,
    COALESCE((
        SELECT exchange_rates.rate
        FROM exchange_rates
        WHERE exchange_rates.base_instrument_id = 1
          AND exchange_rates.quote_instrument_id = (SELECT instrument_id FROM accounts WHERE id = 1)
          AND exchange_rates.deleted_at IS NULL
    ), 1.0) AS usd_to_base,
    CASE settings.language WHEN 'uk' THEN 15.0 WHEN 'en' THEN 1.0 ELSE 0.92 END AS amount_scale,
    CASE settings.language WHEN 'uk' THEN 1000000 ELSE 10000 END AS rounding_unit
FROM settings;

CREATE TEMP TABLE overlay_coin AS
SELECT 34 AS instrument_id, 118420.55 AS usd_price, 9 AS account_id, 'binance:earn:showcase-' AS external_prefix,
       150 AS base_reward, 31 AS reward_spread, 1500 AS first_transaction_id,
       'Binance Earn reward' AS title_en, 'Récompense Binance Earn' AS title_fr, 'Binance-Earn-Prämie' AS title_de,
       'Recompensa de Binance Earn' AS title_es, 'Винагорода Binance Earn' AS title_uk
UNION ALL
SELECT 51, 412.80, 10, 'binance:eth-staking:showcase-', 11000, 2300, 1560,
       'Staking reward', 'Récompense de staking', 'Staking-Prämie', 'Recompensa de staking', 'Винагорода за стейкінг';

DELETE FROM transaction_tags WHERE transaction_id BETWEEN 1500 AND 1699;
DELETE FROM transaction_entries WHERE transaction_id BETWEEN 1500 AND 1699;
DELETE FROM transactions WHERE id BETWEEN 1500 AND 1699;

INSERT OR IGNORE INTO instrument_daily_market_prices (instrument_id, quote_instrument_id, price_date, price, market_cap, volume, source)
WITH RECURSIVE day_offset(days_ago) AS (
    SELECT 0
    UNION ALL
    SELECT days_ago + 1 FROM day_offset WHERE days_ago < 369
)
SELECT
    overlay_coin.instrument_id,
    overlay_locale.instrument_id,
    date('now', '-' || day_offset.days_ago || ' days'),
    overlay_coin.usd_price * overlay_locale.usd_to_base
        * (1.0 - day_offset.days_ago * 0.0016)
        * (1.0 + (((day_offset.days_ago * 37 + 9) % 23) - 11) / 420.0),
    NULL,
    NULL,
    'COINGECKO'
FROM day_offset
CROSS JOIN overlay_coin
CROSS JOIN overlay_locale;

INSERT OR IGNORE INTO historical_exchange_rates (source_instrument_id, target_instrument_id, rate_date, rate)
SELECT instrument_id, quote_instrument_id, price_date, price
FROM instrument_daily_market_prices
WHERE instrument_id IN (SELECT instrument_id FROM overlay_coin)
  AND quote_instrument_id = (SELECT instrument_id FROM overlay_locale)
UNION ALL
SELECT quote_instrument_id, instrument_id, price_date, 1.0 / price
FROM instrument_daily_market_prices
WHERE instrument_id IN (SELECT instrument_id FROM overlay_coin)
  AND quote_instrument_id = (SELECT instrument_id FROM overlay_locale);

CREATE TEMP TABLE overlay_payout AS
WITH RECURSIVE week(week_index) AS (
    SELECT 0
    UNION ALL
    SELECT week_index + 1 FROM week WHERE week_index < 51
)
SELECT
    overlay_coin.first_transaction_id + week.week_index AS id,
    overlay_coin.account_id AS account_id,
    week.week_index * 7 + 1 AS days_ago,
    unixepoch(date('now')) - (week.week_index * 7 + 1) * 86400 + 9 * 3600 + (week.week_index % 5) * 60 AS operated_at,
    overlay_coin.base_reward + (week.week_index * 13) % overlay_coin.reward_spread AS amount,
    overlay_coin.external_prefix || (week.week_index + 1) AS external_id,
    CASE overlay_locale.language
        WHEN 'fr' THEN overlay_coin.title_fr
        WHEN 'de' THEN overlay_coin.title_de
        WHEN 'es' THEN overlay_coin.title_es
        WHEN 'uk' THEN overlay_coin.title_uk
        ELSE overlay_coin.title_en
    END AS title,
    overlay_locale.instrument_id AS base_instrument_id,
    (SELECT instrument_daily_market_prices.price
     FROM instrument_daily_market_prices
     WHERE instrument_daily_market_prices.instrument_id = overlay_coin.instrument_id
       AND instrument_daily_market_prices.quote_instrument_id = overlay_locale.instrument_id
       AND instrument_daily_market_prices.price_date = date('now', '-' || (week.week_index * 7 + 1) || ' days')) AS base_exchange_rate
FROM week
CROSS JOIN overlay_coin
CROSS JOIN overlay_locale
UNION ALL
SELECT
    1620 + week.week_index,
    1,
    week.week_index * 30 + 3,
    unixepoch(date('now')) - (week.week_index * 30 + 3) * 86400 + 10 * 3600,
    CAST(ROUND((36400000 + (week.week_index * 7) % 5 * 900000) * overlay_locale.amount_scale / overlay_locale.rounding_unit)
        * overlay_locale.rounding_unit AS INTEGER),
    NULL,
    'Inzhur dividends',
    overlay_locale.instrument_id,
    1.0
FROM week
CROSS JOIN overlay_locale
WHERE week.week_index < 12;

INSERT INTO transactions (id, created_at, updated_at, type, title, external_id, operated_at, comment, from_account_id, to_account_id, exchange_rate, needs_embedding)
SELECT id, operated_at, operated_at, 'INCOME', title, external_id, operated_at, '', NULL, account_id, 1.0, 0
FROM overlay_payout;

INSERT INTO transaction_entries (id, created_at, updated_at, type, account_id, category_id, transaction_id, amount, exchange_rate, category_source, kind, base_instrument_id, base_exchange_rate, base_amount)
SELECT
    id * 10,
    operated_at,
    operated_at,
    'DEBIT',
    account_id,
    19,
    id,
    amount,
    1.0,
    'USER',
    'PRIMARY',
    base_instrument_id,
    base_exchange_rate,
    CAST(ROUND(amount * base_exchange_rate) AS INTEGER)
FROM overlay_payout;

DROP TABLE overlay_payout;
DROP TABLE overlay_coin;
DROP TABLE overlay_locale;
