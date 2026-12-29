#!/usr/bin/env node

const { execFileSync } = require('node:child_process');
const { generateKeyPairSync } = require('node:crypto');
const { copyFileSync, mkdirSync, writeFileSync } = require('node:fs');
const path = require('node:path');
const fixturesDirectoryPath = path.resolve(__dirname, '../fixtures');
const outputDirectoryPath = process.argv[2];

if (!outputDirectoryPath) {
    console.error('Usage: prepare-date-sensitive-fixtures.js <output-directory>');
    process.exit(1);
}

mkdirSync(outputDirectoryPath, { recursive: true });

// The sqlite3 CLI when the host has it (macOS does, and the self-test wraps it); the
// node:sqlite stand-in in sqlite-fallback/ on hosts without it (the portable Linux runners).
const sqlite3 = (() => {
    try {
        execFileSync('sqlite3', ['-version'], { stdio: 'ignore' });
        return 'sqlite3';
    } catch {
        return path.join(__dirname, 'sqlite-fallback/sqlite3');
    }
})();

const runSqlite = (databasePath, sql) => execFileSync(sqlite3, [databasePath, `PRAGMA synchronous = OFF;\n${sql}`], { stdio: 'inherit' });

const querySqlite = (databasePath, sql) => execFileSync(sqlite3, [databasePath, sql], { encoding: 'utf8' }).trim();

const generatedFixturePaths = [];

const copyFixture = (sourcePath, targetPath) => {
    copyFileSync(sourcePath, targetPath);
    generatedFixturePaths.push(targetPath);
};

const findBalanceMismatches = databasePath => {
    const query = sql => querySqlite(databasePath, sql);
    const hasConsolidation =
        query("SELECT COUNT(*) FROM pragma_table_info('transactions') WHERE name = 'consolidation_parent_transaction_id'") === '1';
    const consolidationCondition = hasConsolidation
        ? "AND t.consolidation_parent_transaction_id IS NULL AND (e.original_transaction_id IS NULL OR t.consolidation_type = 'REFUND')"
        : '';
    const ledgerSum = "COALESCE(SUM(CASE e.type WHEN 'DEBIT' THEN e.amount ELSE -e.amount END), 0)";
    const mismatches = query(
        `
        SELECT a.id || ' stored=' || b.amount || ' ledger=' || ${ledgerSum}
        FROM accounts a
        JOIN account_balances b ON b.account_id = a.id AND b.deleted_at IS NULL
        LEFT JOIN transaction_entries e ON e.account_id = a.id
            AND e.deleted_at IS NULL
            AND EXISTS (
                SELECT 1 FROM transactions t
                WHERE t.id = e.transaction_id AND t.deleted_at IS NULL ${consolidationCondition}
            )
        WHERE a.deleted_at IS NULL AND a.type NOT IN ('CRYPTO_SYNC', 'DEBT')
        GROUP BY a.id, b.amount
        HAVING b.amount != ${ledgerSum};
        `
    );

    return mismatches === '' ? [] : mismatches.split('\n').map(mismatch => `${path.basename(databasePath)} account ${mismatch}`);
};

const shiftTransactionsFixtureToNow = () => {
    const now = Math.floor(Date.now() / 1000);
    const sourcePath = path.join(fixturesDirectoryPath, '14.db');
    const targetPath = path.join(outputDirectoryPath, '14.db');
    const historicalAccountId = 10;
    const historicalTimestamp2011 = 1_306_324_800;
    const historicalTimestamp2026 = 1_779_710_400;
    const historicalAmount2011 = 39_975_247;
    const historicalAmount2026 = 220_435_025;
    const nativeAmountTransferSourceAmount = 650_000_000;
    const nativeAmountTransferTargetAmount = 25_000_000;
    const nativeAmountTransferFeeAmount = 13_000_000;
    const historicalBalance = -(
        historicalAmount2011 +
        historicalAmount2026 +
        nativeAmountTransferSourceAmount +
        nativeAmountTransferFeeAmount
    );
    const missingRateInstrumentId = 234;
    const missingRateAccountId = 11;
    const missingRateCategoryId = 42;
    const missingRateAmount = 15_000_000_000;
    const uncategorizedLargeIncomeAmount = 90_000_000;

    copyFixture(sourcePath, targetPath);
    runSqlite(
        targetPath,
        `
        BEGIN;
        CREATE TEMP TABLE fixture_offset AS
        SELECT ${now} - 86400 - MAX(operated_at) AS seconds
        FROM transactions;

        UPDATE transactions
        SET operated_at = operated_at + (SELECT seconds FROM fixture_offset),
            created_at = created_at + (SELECT seconds FROM fixture_offset),
            updated_at = updated_at + (SELECT seconds FROM fixture_offset);

        UPDATE transaction_entries
        SET created_at = created_at + (SELECT seconds FROM fixture_offset),
            updated_at = updated_at + (SELECT seconds FROM fixture_offset);

        UPDATE account_balances
        SET created_at = created_at + (SELECT seconds FROM fixture_offset),
            updated_at = updated_at + (SELECT seconds FROM fixture_offset);

        INSERT INTO transactions (
            created_at,
            updated_at,
            type,
            title,
            operated_at,
            comment,
            to_account_id,
            exchange_rate
        )
        SELECT
            MIN(operated_at) - 60,
            MIN(operated_at) - 60,
            'INCOME',
            '',
            MIN(operated_at) - 60,
            'E2E Uncategorized Income',
            2,
            1.0
        FROM transactions;

        INSERT INTO transaction_entries (
            created_at,
            updated_at,
            type,
            account_id,
            category_id,
            transaction_id,
            amount
        )
        SELECT
            created_at,
            updated_at,
            'DEBIT',
            2,
            NULL,
            id,
            7000000
        FROM transactions
        WHERE id = last_insert_rowid();

        UPDATE account_balances
        SET amount = amount + 7000000
        WHERE account_id = 2;

        INSERT INTO accounts (
            id,
            created_at,
            updated_at,
            icon,
            "order",
            title,
            type,
            nature,
            instrument_id,
            include_in_net_worth,
            is_active,
            title_search
        )
        VALUES (
            ${historicalAccountId},
            ${now},
            ${now},
            'PiggyBank',
            10,
            'E2E Historical UAH',
            'CASH',
            'ASSET',
            33,
            1,
            1,
            'e2e historical uah'
        );

        INSERT INTO account_balances (
            created_at,
            updated_at,
            account_id,
            amount
        )
        VALUES (
            ${now},
            ${now},
            ${historicalAccountId},
            ${historicalBalance}
        );

        INSERT INTO transactions (
            created_at,
            updated_at,
            type,
            title,
            operated_at,
            comment,
            from_account_id,
            exchange_rate,
            external_source
        )
        VALUES
            (
                ${historicalTimestamp2011},
                ${historicalTimestamp2011},
                'EXPENSE',
                '',
                ${historicalTimestamp2011},
                'E2E Historical UAH 2011',
                ${historicalAccountId},
                1.0,
                'CSV'
            ),
            (
                ${historicalTimestamp2026},
                ${historicalTimestamp2026},
                'EXPENSE',
                '',
                ${historicalTimestamp2026},
                'E2E Historical UAH 2026',
                ${historicalAccountId},
                1.0,
                'CSV'
            );

        INSERT INTO transaction_entries (
            created_at,
            updated_at,
            type,
            account_id,
            category_id,
            transaction_id,
            amount
        )
        SELECT
            created_at,
            updated_at,
            'CREDIT',
            ${historicalAccountId},
            40,
            id,
            CASE comment
                WHEN 'E2E Historical UAH 2011' THEN ${historicalAmount2011}
                ELSE ${historicalAmount2026}
            END
        FROM transactions
        WHERE comment IN ('E2E Historical UAH 2011', 'E2E Historical UAH 2026');

        INSERT INTO transactions (
            created_at,
            updated_at,
            type,
            title,
            operated_at,
            comment,
            from_account_id,
            to_account_id,
            exchange_rate
        )
        SELECT
            MAX(operated_at) + 30,
            MAX(operated_at) + 30,
            'TRANSFER',
            '',
            MAX(operated_at) + 30,
            'E2E Native Amount Transfer',
            ${historicalAccountId},
            1,
            1.0
        FROM transactions;

        INSERT INTO transaction_entries (
            created_at,
            updated_at,
            type,
            account_id,
            category_id,
            transaction_id,
            amount
        )
        SELECT
            created_at,
            updated_at,
            'CREDIT',
            ${historicalAccountId},
            NULL,
            id,
            ${nativeAmountTransferSourceAmount}
        FROM transactions
        WHERE id = last_insert_rowid();

        INSERT INTO transaction_entries (
            created_at,
            updated_at,
            type,
            account_id,
            category_id,
            transaction_id,
            amount
        )
        SELECT
            created_at,
            updated_at,
            'DEBIT',
            1,
            NULL,
            id,
            ${nativeAmountTransferTargetAmount}
        FROM transactions
        WHERE comment = 'E2E Native Amount Transfer';

        INSERT INTO transaction_entries (
            created_at,
            updated_at,
            type,
            account_id,
            category_id,
            transaction_id,
            amount
        )
        SELECT
            created_at,
            updated_at,
            'FEE',
            ${historicalAccountId},
            NULL,
            id,
            ${nativeAmountTransferFeeAmount}
        FROM transactions
        WHERE comment = 'E2E Native Amount Transfer';

        UPDATE account_balances
        SET amount = amount + ${nativeAmountTransferTargetAmount}
        WHERE account_id = 1;

        INSERT INTO instruments (
            id,
            created_at,
            updated_at,
            type,
            code,
            name,
            symbol
        )
        VALUES (
            ${missingRateInstrumentId},
            ${now},
            ${now},
            'FIAT',
            'NOFX',
            'No Rate Currency',
            'NF'
        );

        INSERT INTO accounts (
            id,
            created_at,
            updated_at,
            icon,
            "order",
            title,
            type,
            nature,
            instrument_id,
            include_in_net_worth,
            is_active,
            title_search
        )
        VALUES (
            ${missingRateAccountId},
            ${now},
            ${now},
            'PiggyBank',
            11,
            'E2E Missing Rate',
            'CASH',
            'ASSET',
            ${missingRateInstrumentId},
            1,
            1,
            'e2e missing rate'
        );

        INSERT INTO account_balances (
            created_at,
            updated_at,
            account_id,
            amount
        )
        VALUES (
            ${now},
            ${now},
            ${missingRateAccountId},
            -${missingRateAmount}
        );

        INSERT INTO categories (
            id,
            created_at,
            updated_at,
            title,
            icon,
            title_search
        )
        VALUES (
            ${missingRateCategoryId},
            ${now},
            ${now},
            'E2E Missing Rate Category',
            'Wallet',
            'e2e missing rate category'
        );

        INSERT INTO transactions (
            created_at,
            updated_at,
            type,
            title,
            operated_at,
            comment,
            from_account_id,
            exchange_rate
        )
        SELECT
            MAX(operated_at) + 60,
            MAX(operated_at) + 60,
            'EXPENSE',
            '',
            MAX(operated_at) + 60,
            'E2E Missing Rate Expense',
            ${missingRateAccountId},
            1.0
        FROM transactions;

        INSERT INTO transaction_entries (
            created_at,
            updated_at,
            type,
            account_id,
            category_id,
            transaction_id,
            amount
        )
        SELECT
            created_at,
            updated_at,
            'CREDIT',
            ${missingRateAccountId},
            ${missingRateCategoryId},
            id,
            ${missingRateAmount}
        FROM transactions
        WHERE id = last_insert_rowid();

        INSERT INTO transactions (
            created_at,
            updated_at,
            type,
            title,
            operated_at,
            comment,
            to_account_id,
            exchange_rate
        )
        SELECT
            MIN(operated_at) - 120,
            MIN(operated_at) - 120,
            'INCOME',
            '',
            MIN(operated_at) - 120,
            'E2E Uncategorized Large Income',
            2,
            1.0
        FROM transactions;

        INSERT INTO transaction_entries (
            created_at,
            updated_at,
            type,
            account_id,
            category_id,
            transaction_id,
            amount
        )
        SELECT
            created_at,
            updated_at,
            'DEBIT',
            2,
            NULL,
            id,
            ${uncategorizedLargeIncomeAmount}
        FROM transactions
        WHERE id = last_insert_rowid();

        UPDATE account_balances
        SET amount = amount + ${uncategorizedLargeIncomeAmount}
        WHERE account_id = 2;

        UPDATE settings
        SET updated_at = ${now};

        UPDATE transaction_entries
        SET updated_at = ${now}
        WHERE transaction_id = 3;

        UPDATE transactions SET needs_embedding = 1;

        DROP TABLE fixture_offset;
        COMMIT;
        VACUUM;
        `
    );
};

const buildLocalNoonDate = (year, month, day) => new Date(year, month, day, 12, 0, 0, 0);

const getClampedDay = (year, month, day) => {
    const lastDayOfMonth = new Date(year, month + 1, 0).getDate();

    return Math.min(day, lastDayOfMonth);
};

const buildMonthlyTimestamp = (monthOffset, desiredDay) => {
    const now = new Date();
    const targetMonthDate = new Date(now.getFullYear(), now.getMonth() + monthOffset, 1);
    const targetYear = targetMonthDate.getFullYear();
    const targetMonth = targetMonthDate.getMonth();
    const clampedDay = getClampedDay(targetYear, targetMonth, desiredDay);
    const targetDate = buildLocalNoonDate(targetYear, targetMonth, clampedDay);

    return Math.floor(targetDate.getTime() / 1000);
};

const generateRunwayCryptoFixture = () => {
    const now = Math.floor(Date.now() / 1000);
    const sourcePath = path.join(fixturesDirectoryPath, '29.db');
    const targetPath = path.join(outputDirectoryPath, '29.db');
    const fiatAccountId = 1;
    const defaultInstrumentId = 1;
    const bitcoinInstrumentId = 34;
    const ethereumInstrumentId = 35;
    const eurToUsdRate = 1.1723329425556859;
    const bitcoinToUsdRate = 2500.0;
    const ethereumToUsdRate = 1800.0;
    const runwayFiatBalance = 3_000_000_000;
    const fixtureFiatBalance = 100_000_000;
    const openingAdjustmentTransactionId = 2100;
    const monthlyExpenseAmount = 1_500_000_000;
    const monthlyIncomeAmount = 500_000_000;
    const housingCategoryId = 10;
    const salaryCategoryId = 20;
    const historyDay = 10;
    const firstTransactionId = 2101;
    const monthlyExpenseBaseAmount = Math.round(monthlyExpenseAmount * eurToUsdRate);
    const monthlyIncomeBaseAmount = Math.round(monthlyIncomeAmount * eurToUsdRate);
    const openingAdjustmentAmount = runwayFiatBalance - fixtureFiatBalance + 3 * (monthlyExpenseAmount - monthlyIncomeAmount);
    const openingAdjustmentBaseAmount = Math.round(openingAdjustmentAmount * eurToUsdRate);
    const rateUpdatedAt = now - 900;
    const historyMonths = [-1, -2, -3].map(monthOffset => buildMonthlyTimestamp(monthOffset, historyDay));
    const openingAdjustmentAt = Math.min(...historyMonths) - 86_400;
    const transactionValues = historyMonths
        .flatMap((operatedAt, monthIndex) => [
            `(${firstTransactionId + monthIndex * 2}, ${operatedAt}, ${operatedAt}, 'EXPENSE', 'E2E Runway History', ${operatedAt}, NULL, ${fiatAccountId}, 1.0)`,
            `(${firstTransactionId + monthIndex * 2 + 1}, ${operatedAt}, ${operatedAt}, 'INCOME', 'E2E Runway History', ${operatedAt}, ${fiatAccountId}, NULL, 1.0)`
        ])
        .join(',\n            ');
    const entryValues = historyMonths
        .flatMap((operatedAt, monthIndex) => [
            `(${operatedAt}, ${operatedAt}, 'CREDIT', ${fiatAccountId}, ${housingCategoryId}, ${firstTransactionId + monthIndex * 2}, ${monthlyExpenseAmount}, ${eurToUsdRate}, ${defaultInstrumentId}, ${eurToUsdRate}, ${monthlyExpenseBaseAmount})`,
            `(${operatedAt}, ${operatedAt}, 'DEBIT', ${fiatAccountId}, ${salaryCategoryId}, ${firstTransactionId + monthIndex * 2 + 1}, ${monthlyIncomeAmount}, ${eurToUsdRate}, ${defaultInstrumentId}, ${eurToUsdRate}, ${monthlyIncomeBaseAmount})`
        ])
        .join(',\n            ');

    copyFixture(sourcePath, targetPath);
    runSqlite(
        targetPath,
        `
        BEGIN;

        UPDATE account_balances
        SET amount = ${runwayFiatBalance}, created_at = ${now}, updated_at = ${now}
        WHERE account_id = ${fiatAccountId};

        DELETE FROM transaction_entries WHERE transaction_id BETWEEN 2100 AND 2199;
        DELETE FROM transactions WHERE id BETWEEN 2100 AND 2199;

        INSERT INTO transactions (
            id,
            created_at,
            updated_at,
            type,
            title,
            operated_at,
            to_account_id,
            from_account_id,
            exchange_rate
        )
        VALUES
            (${openingAdjustmentTransactionId}, ${openingAdjustmentAt}, ${openingAdjustmentAt}, 'ADJUSTMENT', '', ${openingAdjustmentAt}, ${fiatAccountId}, NULL, ${eurToUsdRate}),
            ${transactionValues};

        INSERT INTO transaction_entries (
            created_at,
            updated_at,
            type,
            account_id,
            category_id,
            transaction_id,
            amount,
            exchange_rate,
            base_instrument_id,
            base_exchange_rate,
            base_amount
        )
        VALUES
            (${openingAdjustmentAt}, ${openingAdjustmentAt}, 'DEBIT', ${fiatAccountId}, NULL, ${openingAdjustmentTransactionId}, ${openingAdjustmentAmount}, ${eurToUsdRate}, ${defaultInstrumentId}, ${eurToUsdRate}, ${openingAdjustmentBaseAmount}),
            ${entryValues};

        DELETE FROM exchange_rates
        WHERE base_instrument_id IN (${bitcoinInstrumentId}, ${ethereumInstrumentId}) AND quote_instrument_id = ${defaultInstrumentId};

        INSERT INTO exchange_rates (created_at, updated_at, source, base_instrument_id, quote_instrument_id, rate)
        VALUES
            (${rateUpdatedAt}, ${rateUpdatedAt}, 'coingecko.com', ${bitcoinInstrumentId}, ${defaultInstrumentId}, ${bitcoinToUsdRate}),
            (${rateUpdatedAt}, ${rateUpdatedAt}, 'coingecko.com', ${ethereumInstrumentId}, ${defaultInstrumentId}, ${ethereumToUsdRate});

        COMMIT;
        VACUUM;
        `
    );
};

const generateHomeHoldingsFixture = () => {
    const now = Math.floor(Date.now() / 1000);
    const sourcePath = path.join(outputDirectoryPath, '29.db');
    const targetPath = path.join(outputDirectoryPath, '53-home-holdings.db');

    copyFixture(sourcePath, targetPath);
    runSqlite(
        targetPath,
        `
        BEGIN;

        INSERT INTO accounts (id, created_at, updated_at, icon, "order", title, title_search, type, nature, instrument_id, external_id, external_source, integration_id, include_in_net_worth, is_active)
        VALUES
            (5, ${now}, ${now}, 'Coins', 5, 'E2E Binance DOT', 'e2e binance dot', 'CRYPTO_SYNC', 'LIABILITY', 79, 'SPOT:DOT', 'BINANCE', 1, 1, 1),
            (6, ${now}, ${now}, 'Coins', 6, 'E2E Binance FDUSD', 'e2e binance fdusd', 'CRYPTO_SYNC', 'LIABILITY', 160, 'FUNDING:FDUSD', 'BINANCE', 1, 1, 1),
            (7, ${now}, ${now}, 'Coins', 7, 'E2E Binance ETH', 'e2e binance eth', 'CRYPTO_SYNC', 'LIABILITY', 35, 'SPOT:ETH', 'BINANCE', 1, 1, 1);

        INSERT INTO account_balances (account_id, created_at, updated_at, amount)
        VALUES (5, ${now}, ${now}, 0), (6, ${now}, ${now}, 2534), (7, ${now}, ${now}, 1500000);

        INSERT INTO exchange_rates (created_at, updated_at, source, base_instrument_id, quote_instrument_id, rate)
        VALUES
            (${now}, ${now}, 'coingecko.com', 79, 1, 4.12),
            (${now}, ${now}, 'coingecko.com', 160, 1, 1.0);

        COMMIT;
        VACUUM;
        `
    );
};

const generateBudgetMultiCurrencyFixture = () => {
    const sourcePath = path.join(fixturesDirectoryPath, 'budget-multi-currency.db');
    const targetPath = path.join(outputDirectoryPath, 'budget-multi-currency.db');
    const transactionTimestamp = buildMonthlyTimestamp(0, 19);

    copyFixture(sourcePath, targetPath);
    runSqlite(
        targetPath,
        `
        BEGIN;

        UPDATE transactions
        SET operated_at = ${transactionTimestamp},
            created_at = ${transactionTimestamp},
            updated_at = ${transactionTimestamp}
        WHERE id IN (9, 10);

        UPDATE transaction_entries
        SET created_at = ${transactionTimestamp},
            updated_at = ${transactionTimestamp}
        WHERE transaction_id IN (9, 10);

        UPDATE account_balances
        SET amount = -100000000
        WHERE account_id = 3;

        UPDATE settings
        SET updated_at = unixepoch();

        COMMIT;
        VACUUM;
        `
    );
};

const generateRecurringFixture = () => {
    const now = Math.floor(Date.now() / 1000);
    const sourcePath = path.join(fixturesDirectoryPath, '07.db');
    const targetPath = path.join(outputDirectoryPath, '20-recurring-calendar.db');

    const rentDay = 19;
    const gymDay = 24;
    const rentAmount = 120_000_000;
    const gymAmount = 25_000_000;
    const rentDates = [-3, -2, -1, 0].map(monthOffset => buildMonthlyTimestamp(monthOffset, rentDay));
    const gymDates = [-4, -3, -2, -1].map(monthOffset => buildMonthlyTimestamp(monthOffset, gymDay));
    const transactionValues = [
        ...rentDates.map(timestamp => `(${timestamp}, ${timestamp}, 'EXPENSE', 'E2E Recurring Rent', ${timestamp}, '', 1.0)`),
        ...gymDates.map(timestamp => `(${timestamp}, ${timestamp}, 'EXPENSE', 'E2E Recurring Gym', ${timestamp}, '', 1.0)`)
    ].join(',\n            ');
    const totalRecurringAmount = rentAmount * rentDates.length + gymAmount * gymDates.length;

    copyFixture(sourcePath, targetPath);
    runSqlite(
        targetPath,
        `
        BEGIN;

        DELETE FROM transaction_entries;
        DELETE FROM transactions;
        DELETE FROM account_balances;
        DELETE FROM sqlite_sequence
        WHERE name IN ('transactions', 'transaction_entries', 'account_balances');

        UPDATE accounts
        SET title = CASE id
            WHEN 1 THEN 'E2E Recurring Account'
            WHEN 2 THEN 'E2E Recurring Spare'
            ELSE title
        END,
            updated_at = ${now},
            is_active = 1,
            include_in_net_worth = 1;

        UPDATE settings
        SET default_account_id = 1,
            default_instrument_id = 1,
            language = 'en',
            show_cents = 0,
            updated_at = ${now};

        INSERT INTO transactions (
            created_at,
            updated_at,
            type,
            title,
            operated_at,
            comment,
            exchange_rate
        )
        VALUES
            ${transactionValues};

        INSERT INTO transaction_entries (
            created_at,
            updated_at,
            type,
            account_id,
            category_id,
            transaction_id,
            amount
        )
        SELECT
            transactions.created_at,
            transactions.updated_at,
            'CREDIT',
            1,
            CASE transactions.title
                WHEN 'E2E Recurring Rent' THEN 10
                ELSE 15
            END,
            transactions.id,
            CASE transactions.title
                WHEN 'E2E Recurring Rent' THEN ${rentAmount}
                ELSE ${gymAmount}
            END
        FROM transactions
        ORDER BY transactions.id;

        INSERT INTO account_balances (
            created_at,
            updated_at,
            account_id,
            amount
        )
        VALUES
            (${now}, ${now}, 1, -${totalRecurringAmount}),
            (${now}, ${now}, 2, 0);

        UPDATE transactions SET needs_embedding = 1;

        COMMIT;
        VACUUM;
        `
    );
};

const generateConsolidationFixture = () => {
    const sourcePath = path.join(fixturesDirectoryPath, '07.db');
    const targetPath = path.join(outputDirectoryPath, '21.db');

    const now = Math.floor(Date.now() / 1000);
    const tOpening = now - 24 * 60 * 60;
    const tFastExpense = now - 30;
    const tFastIncome = now - 25;
    const tCross = now - 60 * 60;
    const tAtm = now - 90 * 60;
    const tSameBankExpense = now - 120 * 60;
    const tSameBankIncome = tSameBankExpense + 60;
    const tBridge = now - 150 * 60;
    const tBridgeIncome = tBridge + 20;
    const tBridgeChain = now - 180 * 60;
    const tBridgeChainIncome = tBridgeChain + 20;
    const tBridgeChainExpense = tBridgeChain + 30;
    const tBridgeChainTarget = tBridgeChain + 40;
    const tUntouched = now - 5 * 60;

    const uahId = 33;
    const usdId = 1;
    const eurId = 2;

    const monobankIntegrationToken = 'e2e-consolidation-monobank-token';
    const privatbankIntegrationToken = '';

    const u1030 = 1_030_000_000;
    const u200 = 200_000_000;
    const u100 = 100_000_000;
    const u92 = 92_000_000;
    const u500 = 500_000_000;
    const u400 = 400_000_000;
    const u300 = 300_000_000;
    const u50 = 50_000_000;
    const u1000 = 1_000_000_000;

    const balanceA = u1000 - u200 - u50;
    const balanceB = u200;
    const balanceUsd = 0;
    const balanceEur = u92;
    const balanceCard = u1000 - u500;

    copyFixture(sourcePath, targetPath);
    runSqlite(
        targetPath,
        `
        BEGIN;

        DELETE FROM transaction_entries;
        DELETE FROM transactions;
        DELETE FROM transaction_tags;
        DELETE FROM tags;
        DELETE FROM account_balances;
        DELETE FROM accounts;
        DELETE FROM sqlite_sequence
        WHERE name IN ('transactions', 'transaction_entries', 'accounts', 'account_balances', 'transaction_tags', 'tags');

        INSERT INTO accounts (id, created_at, updated_at, icon, "order", title, type, nature, instrument_id, external_source, iban, is_active, include_in_net_worth)
        VALUES
            (1, ${now}, ${now}, 'Wallet',     1, 'E2E Consolidation A',          'BANK_SYNC', 'ASSET', ${uahId}, 'MONOBANK', 'UA000000000000000000000000A1', 1, 1),
            (2, ${now}, ${now}, 'Wallet',     2, 'E2E Consolidation B',          'BANK_SYNC', 'ASSET', ${uahId}, 'MONOBANK', 'UA000000000000000000000000B1', 1, 1),
            (3, ${now}, ${now}, 'Wallet',     3, 'E2E Consolidation USD',        'BANK_SYNC', 'ASSET', ${usdId}, 'MONOBANK', 'UA000000000000000000000000U1', 1, 1),
            (4, ${now}, ${now}, 'Wallet',     4, 'E2E Consolidation EUR',        'BANK_SYNC', 'ASSET', ${eurId}, 'MONOBANK', 'UA000000000000000000000000E1', 1, 1),
            (5, ${now}, ${now}, 'CreditCard', 5, 'E2E Consolidation Card',       'BANK_SYNC', 'ASSET', ${uahId}, 'MONOBANK', 'UA000000000000000000000000C1', 1, 1),
            (6, ${now}, ${now}, 'PiggyBank',   6, 'E2E Consolidation Cash',       'CASH',      'ASSET', ${uahId}, NULL,       NULL,                            1, 1),
            (7, ${now}, ${now}, 'Wallet',     7, 'E2E Consolidation Untouched',  'BANK_SYNC', 'ASSET', ${uahId}, 'MONOBANK', 'UA000000000000000000000000T1', 1, 1),
            (8, ${now}, ${now}, 'Wallet',     8, 'E2E Consolidation Privat Source', 'BANK_SYNC', 'ASSET', ${uahId}, 'PRIVATBANK', 'UA1111111000000000000000000356', 1, 1),
            (9, ${now}, ${now}, 'Wallet',     9, 'E2E Consolidation Privat Target', 'BANK_SYNC', 'ASSET', ${uahId}, 'PRIVATBANK', 'UA1111111000000000000000005524', 1, 1),
            (10, ${now}, ${now}, 'Wallet',   10, 'E2E Consolidation Bridge Source', 'BANK_SYNC', 'ASSET', ${uahId}, 'MONOBANK', 'UA00000000000000000000000BSRC', 1, 1),
            (11, ${now}, ${now}, 'Wallet',   11, 'E2E Consolidation Bridge Middle', 'BANK_SYNC', 'ASSET', ${uahId}, 'MONOBANK', 'UA00000000000000000000000BMID', 1, 1),
            (12, ${now}, ${now}, 'Wallet',   12, 'E2E Consolidation Bridge Target', 'BANK_SYNC', 'ASSET', ${uahId}, 'MONOBANK', 'UA00000000000000000000000BTGT', 1, 1),
            (13, ${now}, ${now}, 'Wallet',   13, 'E2E Consolidation Chain Source',  'BANK_SYNC', 'ASSET', ${uahId}, 'MONOBANK', 'UA00000000000000000000000CSRC', 1, 1),
            (14, ${now}, ${now}, 'Wallet',   14, 'E2E Consolidation Chain Middle',  'BANK_SYNC', 'ASSET', ${uahId}, 'MONOBANK', 'UA00000000000000000000000CMID', 1, 1),
            (15, ${now}, ${now}, 'Wallet',   15, 'E2E Consolidation Chain Target',  'BANK_SYNC', 'ASSET', ${uahId}, 'MONOBANK', 'UA00000000000000000000000CTGT', 1, 1);

        INSERT INTO bank_integrations (id, provider, token, created_at, updated_at)
        VALUES
            (1, 'MONOBANK', '${monobankIntegrationToken}', ${now}, ${now}),
            (3, 'PRIVATBANK', '${privatbankIntegrationToken}', ${now}, ${now});

        UPDATE accounts
        SET integration_id = (
            SELECT id FROM bank_integrations WHERE bank_integrations.provider = accounts.external_source
        )
        WHERE external_source IN ('MONOBANK', 'PRIVATBANK');

        INSERT INTO bank_syncs (account_id, provider, enabled, mode, status, created_at, updated_at)
        VALUES
            (1, 'MONOBANK', 1, 'BACKWARD', 'IDLE', ${now}, ${now}),
            (2, 'MONOBANK', 0, 'BACKWARD', 'IDLE', ${now}, ${now}),
            (3, 'MONOBANK', 0, 'BACKWARD', 'IDLE', ${now}, ${now}),
            (4, 'MONOBANK', 0, 'BACKWARD', 'IDLE', ${now}, ${now}),
            (5, 'MONOBANK', 0, 'BACKWARD', 'IDLE', ${now}, ${now}),
            (7, 'MONOBANK', 0, 'BACKWARD', 'IDLE', ${now}, ${now}),
            (8, 'PRIVATBANK', 0, 'BACKWARD', 'IDLE', ${now}, ${now}),
            (9, 'PRIVATBANK', 0, 'BACKWARD', 'IDLE', ${now}, ${now}),
            (10, 'MONOBANK', 0, 'BACKWARD', 'IDLE', ${now}, ${now}),
            (11, 'MONOBANK', 0, 'BACKWARD', 'IDLE', ${now}, ${now}),
            (12, 'MONOBANK', 0, 'BACKWARD', 'IDLE', ${now}, ${now}),
            (13, 'MONOBANK', 0, 'BACKWARD', 'IDLE', ${now}, ${now}),
            (14, 'MONOBANK', 0, 'BACKWARD', 'IDLE', ${now}, ${now}),
            (15, 'MONOBANK', 0, 'BACKWARD', 'IDLE', ${now}, ${now});

        INSERT INTO transactions (id, created_at, updated_at, type, title, comment, operated_at, exchange_rate, from_account_id, to_account_id, external_source, external_id)
        VALUES
            (1, ${tOpening},     ${tOpening},     'ADJUSTMENT', '',                              '', ${tOpening},     1.0, NULL, 1,    NULL,       NULL),
            (2, ${tOpening},     ${tOpening},     'ADJUSTMENT', '',                              '', ${tOpening},     1.0, NULL, 3,    NULL,       NULL),
            (3, ${tOpening},     ${tOpening},     'ADJUSTMENT', '',                              '', ${tOpening},     1.0, NULL, 5,    NULL,       NULL),
            (4, ${tFastExpense}, ${tFastExpense}, 'EXPENSE',    'E2E Consolidation P1 Out',     '', ${tFastExpense}, 1.0, 1,    NULL, 'MONOBANK', 'e2e-p1-out'),
            (5, ${tFastIncome},  ${tFastIncome},  'INCOME',     'E2E Consolidation P1 In',      '', ${tFastIncome},  1.0, NULL, 2,    'MONOBANK', 'e2e-p1-in'),
            (6, ${tCross},       ${tCross},       'EXPENSE',    'E2E Consolidation P2 Out',     '', ${tCross},       1.0, 3,    NULL, 'MONOBANK', 'e2e-p2-out'),
            (7, ${tCross},       ${tCross},       'INCOME',     'E2E Consolidation P2 In',      '', ${tCross},       1.0, NULL, 4,    'MONOBANK', 'e2e-p2-in'),
            (8, ${tAtm},         ${tAtm},         'EXPENSE',    'E2E Consolidation ATM Out',    '', ${tAtm},         1.0, 5,    NULL, 'MONOBANK', 'e2e-atm-out'),
            (9, ${tUntouched},   ${tUntouched},   'EXPENSE',    'E2E Consolidation Untouched',  '', ${tUntouched},   1.0, 1,    NULL, NULL,        NULL),
            (10, ${tSameBankExpense}, ${tSameBankExpense}, 'EXPENSE', 'E2E Consolidation SameBank Out *5524', '', ${tSameBankExpense}, 1.0, 8, NULL, 'PRIVATBANK', 'e2e-same-bank-out'),
            (11, ${tSameBankIncome}, ${tSameBankIncome}, 'INCOME', 'E2E Consolidation SameBank In *0356', '', ${tSameBankIncome}, 1.0, NULL, 9, 'PRIVATBANK', 'e2e-same-bank-in'),
            (12, ${tBridge}, ${tBridge}, 'EXPENSE', 'E2E Consolidation Bridge Out', '', ${tBridge}, 1.0, 11, NULL, 'MONOBANK', 'e2e-bridge-out'),
            (13, ${tBridgeIncome}, ${tBridgeIncome}, 'INCOME', 'E2E Consolidation Bridge In', '', ${tBridgeIncome}, 1.0, NULL, 11, 'MONOBANK', 'e2e-bridge-in'),
            (14, ${tBridgeChain}, ${tBridgeChain}, 'EXPENSE', 'E2E Consolidation Chain Source', '', ${tBridgeChain}, 1.0, 13, NULL, 'MONOBANK', 'e2e-chain-source'),
            (15, ${tBridgeChainIncome}, ${tBridgeChainIncome}, 'INCOME', 'E2E Consolidation Chain Middle In', '', ${tBridgeChainIncome}, 1.0, NULL, 14, 'MONOBANK', 'e2e-chain-middle-in'),
            (16, ${tBridgeChainExpense}, ${tBridgeChainExpense}, 'EXPENSE', 'E2E Consolidation Bridge Chain Out', '', ${tBridgeChainExpense}, 1.0, 14, NULL, 'MONOBANK', 'e2e-chain-middle-out'),
            (17, ${tBridgeChainTarget}, ${tBridgeChainTarget}, 'INCOME', 'E2E Consolidation Chain Target', '', ${tBridgeChainTarget}, 1.0, NULL, 15, 'MONOBANK', 'e2e-chain-target');

        INSERT INTO transaction_entries (transaction_id, account_id, type, amount, external_id, mcc_category_id, to_iban, created_at, updated_at)
        VALUES
            (1, 1, 'DEBIT',  ${u1000}, NULL,                NULL,                                                       NULL,                                     ${tOpening},     ${tOpening}),
            (2, 3, 'DEBIT',  ${u100},  NULL,                NULL,                                                       NULL,                                     ${tOpening},     ${tOpening}),
            (3, 5, 'DEBIT',  ${u1000}, NULL,                NULL,                                                       NULL,                                     ${tOpening},     ${tOpening}),
            (4, 1, 'CREDIT', ${u200},  'e2e-p1-out-entry',  (SELECT id FROM mcc_categories WHERE mcc = '6011' LIMIT 1), NULL,                                     ${tFastExpense}, ${tFastExpense}),
            (5, 2, 'DEBIT',  ${u200},  'e2e-p1-in-entry',   (SELECT id FROM mcc_categories WHERE mcc = '6011' LIMIT 1), NULL,                                     ${tFastIncome},  ${tFastIncome}),
            (6, 3, 'CREDIT', ${u100},  'e2e-p2-out-entry',  NULL,                                                       NULL,                                     ${tCross},       ${tCross}),
            (7, 4, 'DEBIT',  ${u92},   'e2e-p2-in-entry',   NULL,                                                       NULL,                                     ${tCross},       ${tCross}),
            (8, 5, 'CREDIT', ${u500},  'e2e-atm-out-entry', (SELECT id FROM mcc_categories WHERE mcc = '6011' LIMIT 1), NULL,                                     ${tAtm},         ${tAtm}),
            (9, 1, 'CREDIT', ${u50},   NULL,                NULL,                                                       NULL,                                     ${tUntouched},   ${tUntouched}),
            (10, 8, 'CREDIT', ${u1030}, 'e2e-same-bank-out-entry', (SELECT id FROM mcc_categories WHERE mcc = '4829' LIMIT 1), NULL,                               ${tSameBankExpense}, ${tSameBankExpense}),
            (11, 9, 'DEBIT', ${u1000}, 'e2e-same-bank-in-entry', (SELECT id FROM mcc_categories WHERE mcc = '4829' LIMIT 1), NULL,                                 ${tSameBankIncome}, ${tSameBankIncome}),
            (12, 11, 'CREDIT', ${u300}, 'e2e-bridge-out-entry', (SELECT id FROM mcc_categories WHERE mcc = '4829' LIMIT 1), 'UA00000000000000000000000BTGT',       ${tBridge}, ${tBridge}),
            (13, 11, 'DEBIT', ${u300}, 'e2e-bridge-in-entry', (SELECT id FROM mcc_categories WHERE mcc = '4829' LIMIT 1), 'UA00000000000000000000000BSRC',         ${tBridgeIncome}, ${tBridgeIncome}),
            (14, 13, 'CREDIT', ${u400}, 'e2e-chain-source-entry', (SELECT id FROM mcc_categories WHERE mcc = '4829' LIMIT 1), 'UA00000000000000000000000CTGT',     ${tBridgeChain}, ${tBridgeChain}),
            (15, 14, 'DEBIT', ${u400}, 'e2e-chain-middle-in-entry', (SELECT id FROM mcc_categories WHERE mcc = '4829' LIMIT 1), 'UA00000000000000000000000CSRC',    ${tBridgeChainIncome}, ${tBridgeChainIncome}),
            (16, 14, 'CREDIT', ${u400}, 'e2e-chain-middle-out-entry', (SELECT id FROM mcc_categories WHERE mcc = '4829' LIMIT 1), 'UA00000000000000000000000CTGT',  ${tBridgeChainExpense}, ${tBridgeChainExpense}),
            (17, 15, 'DEBIT', ${u400}, 'e2e-chain-target-entry', (SELECT id FROM mcc_categories WHERE mcc = '4829' LIMIT 1), NULL,                                ${tBridgeChainTarget}, ${tBridgeChainTarget});

        INSERT INTO account_balances (account_id, amount, created_at, updated_at)
        VALUES
            (1, ${balanceA},     ${now}, ${now}),
            (2, ${balanceB},     ${now}, ${now}),
            (3, ${balanceUsd},   ${now}, ${now}),
            (4, ${balanceEur},   ${now}, ${now}),
            (5, ${balanceCard},  ${now}, ${now}),
            (6, 0,               ${now}, ${now}),
            (7, 0,               ${now}, ${now}),
            (8, -${u1030},       ${now}, ${now}),
            (9, ${u1000},        ${now}, ${now}),
            (10, 0,              ${now}, ${now}),
            (11, 0,              ${now}, ${now}),
            (12, 0,              ${now}, ${now}),
            (13, -${u400},       ${now}, ${now}),
            (14, 0,              ${now}, ${now}),
            (15, ${u400},        ${now}, ${now});

        UPDATE settings
        SET default_account_id = 1,
            default_instrument_id = ${uahId},
            language = 'en',
            show_cents = 0,
            updated_at = ${now};

        UPDATE transactions SET needs_embedding = 1;

        COMMIT;
        VACUUM;
        `
    );
};

const generateRefundConsolidationFixture = () => {
    const sourcePath = path.join(fixturesDirectoryPath, '07.db');
    const targetPath = path.join(outputDirectoryPath, '22.db');

    const now = Math.floor(Date.now() / 1000);
    const tOpening = now - 24 * 60 * 60;
    const tPartialExpense = now - 5 * 60;
    const tPartialRefund = now - 4 * 60;
    const tFullExpense = now - 10 * 60;
    const tFullRefund = now - 9 * 60;
    const tAmbiguousFirstExpense = now - 15 * 60;
    const tAmbiguousSecondExpense = now - 14 * 60;
    const tAmbiguousRefund = now - 13 * 60;
    const tLocalizedExpense = now - 2 * 60;
    const tLocalizedRefund = now - 1 * 60;

    const uahId = 33;
    const monobankIntegrationToken = 'e2e-refund-monobank-token';

    const u30 = 30_000_000;
    const u40 = 40_000_000;
    const u55 = 55_000_000;
    const u18 = 18_000_000;
    const u120 = 120_000_000;
    const u1000 = 1_000_000_000;

    const balance = u1000 - u120 + u40 - u55 + u55 - u30 - u30 + u30 - u18 + u18;

    copyFixture(sourcePath, targetPath);

    runSqlite(
        targetPath,
        `
        BEGIN;

        DELETE FROM transaction_entries;
        DELETE FROM transactions;
        DELETE FROM transaction_tags;
        DELETE FROM account_balances;
        DELETE FROM accounts;
        DELETE FROM sqlite_sequence
        WHERE name IN ('transactions', 'transaction_entries', 'accounts', 'account_balances', 'transaction_tags');

        INSERT INTO accounts (id, created_at, updated_at, icon, "order", title, type, nature, instrument_id, external_source, iban, is_active, include_in_net_worth)
        VALUES
            (1, ${now}, ${now}, 'Wallet', 1, 'E2E Refund Card', 'BANK_SYNC', 'ASSET', ${uahId}, 'MONOBANK', 'UA000000000000000000000000R1', 1, 1);

        INSERT INTO bank_integrations (id, provider, token, created_at, updated_at)
        VALUES
            (1, 'MONOBANK', '${monobankIntegrationToken}', ${now}, ${now});

        UPDATE sqlite_sequence
        SET seq = 2
        WHERE name = 'bank_integrations';

        UPDATE accounts
        SET integration_id = (SELECT id FROM bank_integrations WHERE provider = 'MONOBANK');

        INSERT INTO bank_syncs (account_id, provider, enabled, mode, status, created_at, updated_at)
        VALUES
            (1, 'MONOBANK', 0, 'FORWARD', 'IDLE', ${now}, ${now});

        INSERT INTO transactions (id, created_at, updated_at, type, title, comment, operated_at, exchange_rate, from_account_id, to_account_id, external_source, external_id)
        VALUES
            (1, ${tOpening},                 ${tOpening},                 'ADJUSTMENT', '',                     '', ${tOpening},                 1.0, NULL, 1,    NULL,       NULL),
            (2, ${tPartialExpense},          ${tPartialExpense},          'EXPENSE',    'E2E Refund Partial',   '', ${tPartialExpense},          1.0, 1,    NULL, 'MONOBANK', 'e2e-refund-partial-expense'),
            (3, ${tPartialRefund},           ${tPartialRefund},           'INCOME',     'E2E Refund Partial',   '', ${tPartialRefund},           1.0, NULL, 1,    'MONOBANK', 'e2e-refund-partial-income'),
            (4, ${tFullExpense},             ${tFullExpense},             'EXPENSE',    'E2E Refund Full',      '', ${tFullExpense},             1.0, 1,    NULL, 'MONOBANK', 'e2e-refund-full-expense'),
            (5, ${tFullRefund},              ${tFullRefund},              'INCOME',     'E2E Refund Full',      '', ${tFullRefund},              1.0, NULL, 1,    'MONOBANK', 'e2e-refund-full-income'),
            (6, ${tAmbiguousFirstExpense},   ${tAmbiguousFirstExpense},   'EXPENSE',    'E2E Refund Ambiguous', '', ${tAmbiguousFirstExpense},   1.0, 1,    NULL, 'MONOBANK', 'e2e-refund-ambiguous-expense-first'),
            (7, ${tAmbiguousSecondExpense},  ${tAmbiguousSecondExpense},  'EXPENSE',    'E2E Refund Ambiguous', '', ${tAmbiguousSecondExpense},  1.0, 1,    NULL, 'MONOBANK', 'e2e-refund-ambiguous-expense-second'),
            (8, ${tAmbiguousRefund},         ${tAmbiguousRefund},         'INCOME',     'E2E Refund Ambiguous', '', ${tAmbiguousRefund},         1.0, NULL, 1,    'MONOBANK', 'e2e-refund-ambiguous-income'),
            (9, ${tLocalizedExpense},        ${tLocalizedExpense},        'EXPENSE',    'E2E Refund Localized', '', ${tLocalizedExpense},        1.0, 1,    NULL, 'MONOBANK', 'e2e-refund-localized-expense'),
            (10, ${tLocalizedRefund},        ${tLocalizedRefund},        'INCOME',     'Скасування. E2E Refund Localized', '', ${tLocalizedRefund}, 1.0, NULL, 1,    'MONOBANK', 'e2e-refund-localized-income');

        INSERT INTO transaction_entries (transaction_id, account_id, type, amount, external_id, category_id, mcc_category_id, created_at, updated_at)
        VALUES
            (1, 1, 'DEBIT',  ${u1000}, NULL,                         NULL, NULL, ${tOpening},                ${tOpening}),
            (2, 1, 'CREDIT', ${u120},  'e2e-refund-partial-expense',  12,   NULL, ${tPartialExpense},         ${tPartialExpense}),
            (3, 1, 'DEBIT',  ${u40},   'e2e-refund-partial-income',   12,   NULL, ${tPartialRefund},          ${tPartialRefund}),
            (4, 1, 'CREDIT', ${u55},   'e2e-refund-full-expense',     13,   NULL, ${tFullExpense},            ${tFullExpense}),
            (5, 1, 'DEBIT',  ${u55},   'e2e-refund-full-income',      13,   NULL, ${tFullRefund},             ${tFullRefund}),
            (6, 1, 'CREDIT', ${u30},   'e2e-refund-ambiguous-first',  NULL, NULL, ${tAmbiguousFirstExpense},  ${tAmbiguousFirstExpense}),
            (7, 1, 'CREDIT', ${u30},   'e2e-refund-ambiguous-second', NULL, NULL, ${tAmbiguousSecondExpense}, ${tAmbiguousSecondExpense}),
            (8, 1, 'DEBIT',  ${u30},   'e2e-refund-ambiguous-income', NULL, NULL, ${tAmbiguousRefund},        ${tAmbiguousRefund}),
            (9, 1, 'CREDIT', ${u18},   'e2e-refund-localized-expense', 12,   NULL, ${tLocalizedExpense},       ${tLocalizedExpense}),
            (10, 1, 'DEBIT', ${u18},   'e2e-refund-localized-income',  12,   NULL, ${tLocalizedRefund},        ${tLocalizedRefund});

        INSERT INTO account_balances (account_id, amount, created_at, updated_at)
        VALUES
            (1, ${balance}, ${now}, ${now});

        UPDATE settings
        SET default_account_id = 1,
            default_instrument_id = ${uahId},
            language = 'en',
            show_cents = 0,
            updated_at = ${now};

        UPDATE transactions SET needs_embedding = 1;

        COMMIT;
        VACUUM;
        `
    );
};

const generateLongPressActionsFixture = () => {
    const sourcePath = path.join(fixturesDirectoryPath, '12.db');
    const targetPath = path.join(outputDirectoryPath, '15.db');
    const now = Math.floor(Date.now() / 1000);
    const deleteOperatedAt = now - 60;
    const convertOperatedAt = now - 120;
    const expenseSourceAccountId = 1;
    const deleteCategoryId = 40;
    const convertCategoryId = 41;
    const deleteAmount = 25_000_000;
    const convertAmount = 30_000_000;

    copyFixture(sourcePath, targetPath);
    runSqlite(
        targetPath,
        `
        BEGIN;

        INSERT INTO categories (id, created_at, updated_at, title, icon, title_search)
        VALUES
            (${deleteCategoryId}, ${now}, ${now}, 'E2E LongPress Delete', 'Folder', 'e2e longpress delete'),
            (${convertCategoryId}, ${now}, ${now}, 'E2E LongPress Convert', 'Folder', 'e2e longpress convert');

        INSERT INTO transactions (created_at, updated_at, type, title, operated_at, comment, from_account_id, exchange_rate)
        VALUES
            (${deleteOperatedAt}, ${deleteOperatedAt}, 'EXPENSE', '', ${deleteOperatedAt}, 'E2E LongPress Delete Txn', ${expenseSourceAccountId}, 1.0),
            (${convertOperatedAt}, ${convertOperatedAt}, 'EXPENSE', '', ${convertOperatedAt}, 'E2E LongPress Convert Txn', ${expenseSourceAccountId}, 1.0);

        INSERT INTO transaction_entries (created_at, updated_at, type, account_id, category_id, transaction_id, amount)
        SELECT created_at, updated_at, 'CREDIT', ${expenseSourceAccountId}, ${deleteCategoryId}, id, ${deleteAmount}
        FROM transactions
        WHERE comment = 'E2E LongPress Delete Txn';

        INSERT INTO transaction_entries (created_at, updated_at, type, account_id, category_id, transaction_id, amount)
        SELECT created_at, updated_at, 'CREDIT', ${expenseSourceAccountId}, ${convertCategoryId}, id, ${convertAmount}
        FROM transactions
        WHERE comment = 'E2E LongPress Convert Txn';

        UPDATE account_balances
        SET amount = amount - ${deleteAmount + convertAmount}, updated_at = ${now}
        WHERE account_id = ${expenseSourceAccountId};

        UPDATE transactions SET needs_embedding = 1;

        COMMIT;
        VACUUM;
        `
    );
};

const generateMatchingRulesFixture = () => {
    const sourcePath = path.join(fixturesDirectoryPath, '25.db');
    const targetPath = path.join(outputDirectoryPath, '34-matching-rules.db');
    const now = Math.floor(Date.now() / 1000);
    const rulesTestAccountId = 3;
    const rulesTestCategoryId = 42;
    const groceriesCategoryId = 11;
    const rulesTestTagId = 1;
    const expenseAmount = 25_000_000;

    copyFixture(sourcePath, targetPath);
    runSqlite(
        targetPath,
        `
        BEGIN;

        INSERT INTO rules (id, created_at, updated_at, enabled, condition_match_type)
        VALUES
            (1, ${now}, ${now}, 1, 'ALL'),
            (2, ${now}, ${now}, 1, 'ALL');

        INSERT INTO rule_conditions (created_at, updated_at, rule_id, field, operator, value)
        VALUES
            (${now}, ${now}, 1, 'COMMENT', 'CONTAINS', 'E2E Pill Navigation'),
            (${now}, ${now}, 2, 'COMMENT', 'CONTAINS', 'Pill Navigation');

        INSERT INTO rule_actions (created_at, updated_at, rule_id, type, category_id, tag_id)
        VALUES
            (${now}, ${now}, 1, 'SET_CATEGORY', ${groceriesCategoryId}, NULL),
            (${now}, ${now}, 2, 'ADD_TAG', NULL, ${rulesTestTagId});

        INSERT INTO transactions (id, created_at, updated_at, type, title, operated_at, comment, from_account_id, exchange_rate, needs_embedding)
        VALUES
            (9, ${now}, ${now}, 'EXPENSE', '', ${now}, 'E2E Pill Navigation', ${rulesTestAccountId}, 1.0, 1),
            (10, ${now}, ${now}, 'EXPENSE', '', ${now}, 'Solo Pill Navigation', ${rulesTestAccountId}, 1.0, 1);

        INSERT INTO transaction_entries (created_at, updated_at, type, account_id, category_id, transaction_id, amount)
        VALUES
            (${now}, ${now}, 'CREDIT', ${rulesTestAccountId}, ${rulesTestCategoryId}, 9, ${expenseAmount}),
            (${now}, ${now}, 'CREDIT', ${rulesTestAccountId}, ${rulesTestCategoryId}, 10, ${expenseAmount});

        UPDATE account_balances
        SET amount = amount - ${expenseAmount * 2}, updated_at = ${now}
        WHERE account_id = ${rulesTestAccountId};

        COMMIT;
        VACUUM;
        `
    );
};

const generateCategoryTagSuggestionsFixture = () => {
    const targetPath = path.join(outputDirectoryPath, '55-category-tag-suggestions.db');
    const entertainmentCategoryId = 24;
    const subscriptionTagId = 2;
    const singleUseTagId = 1;
    const emptyAccountId = 4;

    copyFixture(path.join(fixturesDirectoryPath, '25.db'), targetPath);
    runSqlite(
        targetPath,
        `
        BEGIN;
        UPDATE settings SET is_ai_enabled = 1, default_account_id = ${emptyAccountId};
        UPDATE accounts SET title = 'Everyday', title_search = 'everyday' WHERE id = ${emptyAccountId};
        UPDATE transaction_entries
        SET category_id = ${entertainmentCategoryId}, category_source = 'USER', type = 'CREDIT', amount = ABS(amount)
        WHERE transaction_id IN (5, 6, 7, 8);
        INSERT INTO transaction_tags (transaction_id, tag_id, is_primary)
        VALUES (5, ${subscriptionTagId}, 1), (6, ${subscriptionTagId}, 1), (7, ${singleUseTagId}, 1);
        COMMIT;
        `
    );
};

const generateEditFormLayoutFixture = () => {
    const sourcePath = path.join(fixturesDirectoryPath, '25.db');
    const targetPath = path.join(outputDirectoryPath, '46-edit-form-layout.db');
    const now = Math.floor(Date.now() / 1000);
    const accountId = 3;
    const categoryId = 42;
    const groceriesCategoryId = 11;
    const matchedOnceTitle = 'E2E Layout Matched Once';
    const matchedTwiceTitle = 'E2E Layout Matched Twice';
    const transactions = [
        { id: 101, title: 'E2E Layout Short', amount: 1_000_000 },
        { id: 102, title: 'E2E Layout Long Merchant Title That Wraps Onto A Second Line — Imported bank merchant description exceeding the create form title limit', amount: 1_100_000 },
        { id: 103, title: matchedOnceTitle, amount: 1_200_000 },
        { id: 104, title: matchedTwiceTitle, amount: 1_300_000 }
    ];
    const rules = [
        { id: 901, title: matchedOnceTitle },
        { id: 902, title: matchedTwiceTitle },
        { id: 903, title: matchedTwiceTitle }
    ];
    const operatedAt = transactionId => now - (105 - transactionId) * 60;
    const totalAmount = transactions.reduce((total, { amount }) => total + amount, 0);
    const transactionValues = transactions
        .map(
            ({ id, title }) =>
                `(${id}, ${operatedAt(id)}, ${operatedAt(id)}, 'EXPENSE', '${title}', ${operatedAt(id)}, '${title}', ${accountId}, 1.0, 1)`
        )
        .join(',\n            ');
    const entryValues = transactions
        .map(
            ({ id, amount }) =>
                `(${operatedAt(id)}, ${operatedAt(id)}, 'CREDIT', ${accountId}, ${categoryId}, ${id}, ${amount}, 1.0, 'USER', 1, 1.0, ${amount}, 'PRIMARY')`
        )
        .join(',\n            ');
    const ruleValues = rules.map(({ id }) => `(${id}, ${now}, ${now}, 1, 'ALL')`).join(',\n            ');
    const conditionValues = rules
        .map(({ id, title }) => `(${now}, ${now}, ${id}, 'TITLE', 'CONTAINS', '${title}')`)
        .join(',\n            ');
    const actionValues = rules
        .map(({ id }) => `(${now}, ${now}, ${id}, 'SET_CATEGORY', ${groceriesCategoryId}, NULL)`)
        .join(',\n            ');

    copyFixture(sourcePath, targetPath);
    runSqlite(
        targetPath,
        `
        BEGIN;

        INSERT INTO transactions (id, created_at, updated_at, type, title, operated_at, comment, from_account_id, exchange_rate, needs_embedding)
        VALUES
            ${transactionValues};

        INSERT INTO transaction_entries (
            created_at,
            updated_at,
            type,
            account_id,
            category_id,
            transaction_id,
            amount,
            exchange_rate,
            category_source,
            base_instrument_id,
            base_exchange_rate,
            base_amount,
            kind
        )
        VALUES
            ${entryValues};

        INSERT INTO rules (id, created_at, updated_at, enabled, condition_match_type)
        VALUES
            ${ruleValues};

        INSERT INTO rule_conditions (created_at, updated_at, rule_id, field, operator, value)
        VALUES
            ${conditionValues};

        INSERT INTO rule_actions (created_at, updated_at, rule_id, type, category_id, tag_id)
        VALUES
            ${actionValues};

        UPDATE account_balances
        SET amount = amount - ${totalAmount}, updated_at = ${now}
        WHERE account_id = ${accountId};

        COMMIT;
        VACUUM;
        `
    );
};

const generateDebtSettlementFixture = () => {
    const sourcePath = path.join(fixturesDirectoryPath, '31-debt.db');
    const targetPath = path.join(outputDirectoryPath, '31-debt.db');
    const now = Math.floor(Date.now() / 1000);
    const usdInstrumentId = 1;
    const eurInstrumentId = 2;
    const transactionAccountId = 1;
    const eurFundingAccountId = 3;
    const attachmentCategoryId = 41;
    const bankFeeCategoryId = 32;
    const feeTransactionId = 14;
    const feeAmount = 5_000_000;
    const eurToUsdRateSql = `(SELECT 1.0 / rate FROM historical_exchange_rates WHERE source_instrument_id = ${usdInstrumentId} AND target_instrument_id = ${eurInstrumentId} ORDER BY rate_date DESC LIMIT 1)`;
    const transactions = [
        { id: 8, type: 'EXPENSE', comment: 'E2E Debt Attach Expense', accountId: transactionAccountId, amount: 100_000_000 },
        { id: 9, type: 'INCOME', comment: 'E2E Debt Attach Income', accountId: transactionAccountId, amount: 109_000_000 },
        { id: 10, type: 'EXPENSE', comment: 'E2E Lent Debt Extra Lending', accountId: eurFundingAccountId, amount: 500_000_000 },
        { id: 11, type: 'EXPENSE', comment: 'E2E Borrowed Debt Attach Expense', accountId: transactionAccountId, amount: 2_000_000_000 },
        { id: 12, type: 'INCOME', comment: 'E2E Borrowed Debt Attach Income', accountId: transactionAccountId, amount: 109_000_000 },
        { id: 13, type: 'INCOME', comment: 'E2E Completed Debt Attach Income', accountId: transactionAccountId, amount: 300_000_000 },
        {
            id: feeTransactionId,
            type: 'EXPENSE',
            comment: 'E2E Fee Debt Attach Expense',
            accountId: transactionAccountId,
            amount: 100_000_000
        },
        { id: 15, type: 'EXPENSE', comment: 'E2E Cross Currency Debt Attach', accountId: transactionAccountId, amount: 100_000_000 }
    ];
    const getOperatedAt = transactionId => now - (transactionId - 7) * 60;
    const getSignedAmount = ({ type, amount }) => (type === 'INCOME' ? amount : -amount);
    const getAccountDelta = accountId =>
        transactions
            .filter(transaction => transaction.accountId === accountId)
            .reduce((total, transaction) => total + getSignedAmount(transaction), 0);
    const transactionValues = transactions
        .map(({ id, type, comment, accountId }) => {
            const operatedAt = getOperatedAt(id);
            const toAccountId = type === 'INCOME' ? accountId : 'NULL';
            const fromAccountId = type === 'INCOME' ? 'NULL' : accountId;

            return `(${id}, ${operatedAt}, ${operatedAt}, '${type}', '', ${operatedAt}, '${comment}', ${toAccountId}, ${fromAccountId}, 1.0, 1)`;
        })
        .join(',\n            ');
    const entryValues = transactions
        .map(({ id, type, accountId, amount }) => {
            const operatedAt = getOperatedAt(id);
            const entryType = type === 'INCOME' ? 'DEBIT' : 'CREDIT';
            const baseExchangeRate = accountId === eurFundingAccountId ? eurToUsdRateSql : '1.0';

            return `(${operatedAt}, ${operatedAt}, '${entryType}', ${accountId}, ${attachmentCategoryId}, ${id}, ${amount}, 1.0, 'USER', ${usdInstrumentId}, ${baseExchangeRate}, CAST(ROUND(${amount} * ${baseExchangeRate}) AS INTEGER), 'PRIMARY')`;
        })
        .join(',\n            ');
    const feeOperatedAt = getOperatedAt(feeTransactionId);

    copyFixture(sourcePath, targetPath);
    runSqlite(
        targetPath,
        `
        BEGIN;

        INSERT INTO categories (id, created_at, updated_at, title, icon, title_search)
        VALUES (${attachmentCategoryId}, ${now}, ${now}, 'E2E Debt Attachment Category', 'Folder', 'e2e debt attachment category');

        INSERT INTO transactions (id, created_at, updated_at, type, title, operated_at, comment, to_account_id, from_account_id, exchange_rate, needs_embedding)
        VALUES
            ${transactionValues};

        INSERT INTO transaction_entries (
            created_at,
            updated_at,
            type,
            account_id,
            category_id,
            transaction_id,
            amount,
            exchange_rate,
            category_source,
            base_instrument_id,
            base_exchange_rate,
            base_amount,
            kind
        )
        VALUES
            ${entryValues},
            (${feeOperatedAt}, ${feeOperatedAt}, 'FEE', ${transactionAccountId}, ${bankFeeCategoryId}, ${feeTransactionId}, ${feeAmount}, 1.0, 'FEE', ${usdInstrumentId}, 1.0, ${feeAmount}, 'PRIMARY');

        UPDATE account_balances
        SET amount = amount + ${getAccountDelta(transactionAccountId) - feeAmount}, updated_at = ${now}
        WHERE account_id = ${transactionAccountId};

        UPDATE account_balances
        SET amount = amount + ${getAccountDelta(eurFundingAccountId)}, updated_at = ${now}
        WHERE account_id = ${eurFundingAccountId};

        COMMIT;
        VACUUM;
        `
    );
};

const shiftTransactionInfoFixtureToNow = () => {
    const now = Math.floor(Date.now() / 1000);
    const sourcePath = path.join(fixturesDirectoryPath, '31-transaction-info.db');
    const targetPath = path.join(outputDirectoryPath, '31-transaction-info.db');

    copyFixture(sourcePath, targetPath);
    runSqlite(
        targetPath,
        `
        BEGIN;
        CREATE TEMP TABLE fixture_offset AS
        SELECT ${now} - 86400 - MAX(operated_at) AS seconds
        FROM transactions;

        UPDATE transactions
        SET operated_at = operated_at + (SELECT seconds FROM fixture_offset),
            created_at = created_at + (SELECT seconds FROM fixture_offset),
            updated_at = updated_at + (SELECT seconds FROM fixture_offset);

        UPDATE transaction_entries
        SET created_at = created_at + (SELECT seconds FROM fixture_offset),
            updated_at = updated_at + (SELECT seconds FROM fixture_offset);

        UPDATE account_balances
        SET created_at = created_at + (SELECT seconds FROM fixture_offset),
            updated_at = updated_at + (SELECT seconds FROM fixture_offset);
        COMMIT;
        VACUUM;
        `
    );
};

shiftTransactionsFixtureToNow();
shiftTransactionInfoFixtureToNow();
const generateListJourneyFixture = () => {
    const targetPath = path.join(outputDirectoryPath, '57-list-journey.db');
    const today = new Date();
    const seconds = (monthsBack, day) => Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - monthsBack, day, 12) / 1000;
    const tied = seconds(1, 15);
    const account = (id, title, balance) => `
        INSERT INTO accounts (id, icon, "order", title, type, nature, instrument_id, include_in_net_worth, is_active, title_search)
        VALUES (${id}, 'Home', ${id}, '${title}', 'CASH', 'ASSET', 1, 1, 1, '${title.toLowerCase()}');
        INSERT INTO account_balances (account_id, amount) VALUES (${id}, ${balance * 1000000});`;
    const transaction = (id, type, comment, operatedAt, from, to, parent = 'NULL') => `
        INSERT INTO transactions (id, created_at, updated_at, type, title, comment, operated_at, from_account_id, to_account_id, exchange_rate, consolidation_parent_transaction_id, consolidation_type)
        VALUES (${id}, ${operatedAt}, ${operatedAt}, '${type}', '', '${comment}', ${operatedAt}, ${from}, ${to}, 1.0, ${parent}, ${parent === 'NULL' ? 'NULL' : "'TRANSFER_PAIR'"});`;
    const entry = (transactionId, type, accountId, amount, categoryId = 'NULL') => `
        INSERT INTO transaction_entries (transaction_id, type, account_id, category_id, amount, exchange_rate, base_instrument_id, base_exchange_rate, base_amount)
        VALUES (${transactionId}, '${type}', ${accountId}, ${categoryId}, ${amount * 1000000}, 1.0, 1, 1.0, ${amount * 1000000});`;
    const expense = (id, comment, operatedAt, accountId, amount) =>
        transaction(id, 'EXPENSE', comment, operatedAt, accountId, 'NULL') + entry(id, 'CREDIT', accountId, amount, 901);
    const tiedExpenses = Array.from({ length: 45 }, (_, index) =>
        expense(1001 + index, `E2E Journey ${String(index + 1).padStart(2, '0')}`, tied, 20, index + 1)
    );

    copyFixture(path.join(fixturesDirectoryPath, '08.db'), targetPath);
    runSqlite(
        targetPath,
        `
        BEGIN;
        UPDATE account_balances SET amount = 100000000 WHERE account_id = 1;
        INSERT INTO categories (id, title, icon, title_search) VALUES
            (901, 'E2E Journey Category', 'ShoppingBasket', 'e2e journey category'),
            (902, 'E2E Journey Moved', 'Utensils', 'e2e journey moved');
        INSERT INTO tags (id, title, title_search) VALUES (901, 'E2E Journey Tag', 'e2e journey tag');
        ${account(20, 'E2E Journey Cash', 965)}
        ${account(21, 'E2E Journey Other', -23)}
        ${account(22, 'E2E Journey Target', 5)}
        ${transaction(1000, 'ADJUSTMENT', '', seconds(2, 15), 'NULL', 20)}
        ${entry(1000, 'DEBIT', 20, 2000)}
        ${tiedExpenses.join('')}
        ${[1101, 1102, 1103].map(id => expense(id, `E2E Journey Noise ${id}`, seconds(1, 20), 21, 1)).join('')}
        ${expense(1201, 'E2E Journey Twin', seconds(1, 18), 21, 7)}
        ${expense(1202, 'E2E Journey Twin', seconds(1, 18), 21, 8)}
        ${transaction(1204, 'TRANSFER', 'E2E Journey Canonical', seconds(1, 17), 21, 22)}
        ${entry(1204, 'CREDIT', 21, 5)}
        ${entry(1204, 'DEBIT', 22, 5)}
        ${transaction(1205, 'EXPENSE', 'E2E Journey Hidden', seconds(1, 17), 21, 'NULL', 1204)}
        ${entry(1205, 'CREDIT', 21, 5)}
        COMMIT;
        VACUUM;
        `
    );
};

const generateCategorizeInboxFixture = () => {
    const sourcePath = path.join(fixturesDirectoryPath, '07.db');
    const targetPath = path.join(outputDirectoryPath, 'uncategorized-inbox.db');

    const now = Math.floor(Date.now() / 1000);
    const day = 24 * 60 * 60;
    const usdId = 1;
    const groceriesCategoryId = 11;
    const restaurantsCategoryId = 12;
    const coffeeTagId = 1;
    const grocerTagId = 2;

    const historicalCoffeeAmountOne = 5_000_000;
    const historicalCoffeeAmountTwo = 6_000_000;
    const uncategorizedCoffeeAmountOne = 7_000_000;
    const uncategorizedCoffeeAmountTwo = 8_000_000;
    const uncategorizedFillerAmount = 9_000_000;
    const taggedGrocerAmountOne = 3_000_000;
    const taggedGrocerAmountTwo = 4_000_000;
    const untaggedGrocerAmountOne = 2_000_000;
    const untaggedGrocerAmountTwo = 1_000_000;
    const accountBalance = -(
        historicalCoffeeAmountOne +
        historicalCoffeeAmountTwo +
        uncategorizedCoffeeAmountOne +
        uncategorizedCoffeeAmountTwo +
        uncategorizedFillerAmount +
        taggedGrocerAmountOne +
        taggedGrocerAmountTwo +
        untaggedGrocerAmountOne +
        untaggedGrocerAmountTwo
    );

    copyFixture(sourcePath, targetPath);
    runSqlite(
        targetPath,
        `
        BEGIN;

        DELETE FROM transaction_entries;
        DELETE FROM transactions;
        DELETE FROM transaction_tags;
        DELETE FROM account_balances;
        DELETE FROM accounts;
        DELETE FROM sqlite_sequence
        WHERE name IN ('transactions', 'transaction_entries', 'accounts', 'account_balances', 'transaction_tags');

        INSERT INTO accounts (id, created_at, updated_at, icon, "order", title, type, nature, instrument_id, is_active, include_in_net_worth)
        VALUES (1, ${now}, ${now}, 'Wallet', 1, 'E2E Categorize Bank', 'BANK', 'ASSET', ${usdId}, 1, 1);

        INSERT INTO transactions (id, created_at, updated_at, type, title, comment, operated_at, exchange_rate, from_account_id, to_account_id)
        VALUES
            (1, ${now - 20 * day}, ${now - 20 * day}, 'EXPENSE', 'E2E Confident Coffee', '', ${now - 20 * day}, 1.0, 1, NULL),
            (2, ${now - 15 * day}, ${now - 15 * day}, 'EXPENSE', 'E2E Confident Coffee', '', ${now - 15 * day}, 1.0, 1, NULL),
            (3, ${now - 2 * day},  ${now - 2 * day},  'EXPENSE', 'E2E Confident Coffee', '', ${now - 2 * day},  1.0, 1, NULL),
            (4, ${now - 1 * day},  ${now - 1 * day},  'EXPENSE', 'E2E Confident Coffee', '', ${now - 1 * day},  1.0, 1, NULL),
            (5, ${now - 3 * day},  ${now - 3 * day},  'EXPENSE', 'E2E Categorize Filler', '', ${now - 3 * day}, 1.0, 1, NULL),
            (6, ${now - 25 * day}, ${now - 25 * day}, 'EXPENSE', 'E2E Tagged Grocer', '', ${now - 25 * day}, 1.0, 1, NULL),
            (7, ${now - 22 * day}, ${now - 22 * day}, 'EXPENSE', 'E2E Tagged Grocer', '', ${now - 22 * day}, 1.0, 1, NULL),
            (8, ${now - 5 * day},  ${now - 5 * day},  'EXPENSE', 'E2E Tagged Grocer', '', ${now - 5 * day},  1.0, 1, NULL),
            (9, ${now - 4 * day},  ${now - 4 * day},  'EXPENSE', 'E2E Tagged Grocer', '', ${now - 4 * day},  1.0, 1, NULL);

        INSERT INTO transaction_entries (transaction_id, account_id, type, category_id, amount)
        VALUES
            (1, 1, 'CREDIT', ${restaurantsCategoryId}, ${historicalCoffeeAmountOne}),
            (2, 1, 'CREDIT', ${restaurantsCategoryId}, ${historicalCoffeeAmountTwo}),
            (3, 1, 'CREDIT', NULL, ${uncategorizedCoffeeAmountOne}),
            (4, 1, 'CREDIT', NULL, ${uncategorizedCoffeeAmountTwo}),
            (5, 1, 'CREDIT', NULL, ${uncategorizedFillerAmount}),
            (6, 1, 'CREDIT', ${groceriesCategoryId}, ${taggedGrocerAmountOne}),
            (7, 1, 'CREDIT', ${groceriesCategoryId}, ${taggedGrocerAmountTwo}),
            (8, 1, 'CREDIT', ${groceriesCategoryId}, ${untaggedGrocerAmountOne}),
            (9, 1, 'CREDIT', ${groceriesCategoryId}, ${untaggedGrocerAmountTwo});

        INSERT INTO tags (id, created_at, updated_at, title, title_search)
        VALUES
            (${coffeeTagId}, ${now}, ${now}, 'E2E Coffee Tag', 'e2e coffee tag'),
            (${grocerTagId}, ${now}, ${now}, 'E2E Grocer Tag', 'e2e grocer tag');

        INSERT INTO transaction_tags (transaction_id, tag_id, is_primary)
        VALUES
            (1, ${coffeeTagId}, 1),
            (2, ${coffeeTagId}, 1),
            (6, ${grocerTagId}, 1),
            (7, ${grocerTagId}, 1);

        INSERT INTO account_balances (account_id, amount, created_at, updated_at)
        VALUES (1, ${accountBalance}, ${now}, ${now});

        UPDATE settings
        SET default_account_id = 1,
            default_instrument_id = ${usdId},
            language = 'en',
            show_cents = 0,
            updated_at = ${now};

        UPDATE transactions SET needs_embedding = 1;

        COMMIT;
        VACUUM;
        `
    );
};

const generateReceiptScanFixture = () => {
    const sourcePath = path.join(fixturesDirectoryPath, '12.db');
    const targetPath = path.join(outputDirectoryPath, '42-receipt-scan.db');
    const now = Math.floor(Date.now() / 1000);
    const operatedAt = now - 3600;
    const expenseSourceAccountId = 1;
    const receiptTransactionId = 4242;
    const receiptAmount = 62_100_000;
    const receiptCategoryId = 15;

    copyFixture(sourcePath, targetPath);
    runSqlite(
        targetPath,
        `
        BEGIN;

        INSERT INTO transactions (id, created_at, updated_at, type, title, operated_at, comment, from_account_id, exchange_rate)
        VALUES (${receiptTransactionId}, ${operatedAt}, ${operatedAt}, 'EXPENSE', '', ${operatedAt}, 'E2E Receipt Target', ${expenseSourceAccountId}, 1.0);

        INSERT INTO transaction_entries (created_at, updated_at, type, account_id, category_id, transaction_id, amount)
        VALUES (${operatedAt}, ${operatedAt}, 'CREDIT', ${expenseSourceAccountId}, ${receiptCategoryId}, ${receiptTransactionId}, ${receiptAmount});

        UPDATE account_balances
        SET amount = amount - ${receiptAmount}, updated_at = ${now}
        WHERE account_id = ${expenseSourceAccountId};

        UPDATE transactions SET needs_embedding = 1;

        COMMIT;
        VACUUM;
        `
    );
};

const generateBinanceSyncErrorFixture = () => {
    const sourcePath = path.join(fixturesDirectoryPath, '12.db');
    const targetPath = path.join(outputDirectoryPath, '43-binance-sync-error.db');
    const now = Math.floor(Date.now() / 1000);
    const ethInstrumentId = 35;
    const binanceAccountId = 90;

    copyFixture(sourcePath, targetPath);
    runSqlite(
        targetPath,
        `
        BEGIN;

        INSERT INTO bank_integrations (id, provider, token, created_at, updated_at)
        VALUES (90, 'BINANCE', '{"apiKey":"e2eBinanceApiKey","apiSecret":"e2eBinanceApiSecret"}', ${now}, ${now});

        INSERT INTO accounts (id, created_at, updated_at, icon, "order", title, title_search, type, nature, instrument_id, external_id, external_source, integration_id, include_in_net_worth, is_active)
        VALUES (${binanceAccountId}, ${now}, ${now}, 'Bitcoin', 90, 'E2E Binance SPOT ETH', 'e2e binance spot eth', 'CRYPTO_SYNC', 'ASSET', ${ethInstrumentId}, 'SPOT:ETH', 'BINANCE', 90, 1, 1);

        INSERT INTO bank_syncs (account_id, provider, enabled, mode, status, error_count, last_error, last_warning, created_at, updated_at)
        VALUES (${binanceAccountId}, 'BINANCE', 1, 'FORWARD', 'FAILED', 1, 'Service unavailable from a restricted location', 'REGION_UNAVAILABLE', ${now}, ${now});

        COMMIT;
        VACUUM;
        `
    );
};

const generateEnableBankingFixture = () => {
    const sourcePath = path.join(fixturesDirectoryPath, '31-debt.db');
    const targetPath = path.join(outputDirectoryPath, '44-enable-banking.db');
    const nowMs = Date.now();
    const now = Math.floor(nowMs / 1000);
    const eurInstrumentId = 2;
    const isoInDays = days => new Date(nowMs + days * 24 * 60 * 60 * 1000).toISOString();
    const token = (sessionId, validUntil) =>
        JSON.stringify({
            applicationId: 'e2e00000-0000-4000-8000-000000000000',
            sessionId,
            aspspName: 'E2E Synthetic Bank',
            aspspCountry: 'DE',
            validUntil
        });
    const integrations = [
        {
            id: 91,
            label: 'E2E Valid Bank',
            token: token('e2e-session-valid', isoInDays(60)),
            errorCode: null,
            accounts: ['Current', 'Savings']
        },
        {
            id: 92,
            label: 'E2E Expired Bank',
            token: token('e2e-session-expired', isoInDays(-3)),
            errorCode: 'CONSENT_EXPIRED',
            accounts: ['Current']
        },
        {
            id: 93,
            label: 'E2E Unlinked Bank',
            token: token('e2e-session-unlinked', isoInDays(60)),
            errorCode: 'ACCOUNT_NOT_LINKED',
            accounts: ['Current']
        },
        {
            id: 94,
            label: 'E2E Keyless Bank',
            token: token('e2e-session-keyless', isoInDays(60)),
            errorCode: 'UNAUTHORIZED',
            accounts: ['Current']
        }
    ];
    const accounts = integrations.flatMap(integration =>
        integration.accounts.map((name, index) => ({ id: integration.id * 10 + index, integration, title: `${integration.label} ${name}` }))
    );

    const connectAccount = { id: 960, title: 'E2E Statement Account', rowAmount: 7000000, lastRowAt: now - 10 * 24 * 60 * 60 };

    copyFixture(sourcePath, targetPath);
    runSqlite(
        targetPath,
        `
        BEGIN;

        INSERT INTO bank_integrations (id, provider, token, label, created_at, updated_at)
        VALUES ${integrations.map(integration => `(${integration.id}, 'ENABLE_BANKING', '${integration.token}', '${integration.label}', ${now}, ${now})`).join(',\n')};

        INSERT INTO accounts (id, created_at, updated_at, icon, "order", title, title_search, type, nature, instrument_id, external_id, external_source, integration_id, include_in_net_worth, is_active)
        VALUES ${accounts.map(account => `(${account.id}, ${now}, ${now}, 'Wallet', ${account.id}, '${account.title}', '${account.title.toLowerCase()}', 'BANK_SYNC', 'ASSET', ${eurInstrumentId}, 'e2e-hash-${account.id}', 'ENABLE_BANKING', ${account.integration.id}, 1, 1)`).join(',\n')};

        INSERT INTO account_balances (account_id, amount, created_at, updated_at)
        VALUES ${accounts.map(account => `(${account.id}, 0, ${now}, ${now})`).join(',\n')};

        INSERT INTO bank_syncs (account_id, provider, enabled, mode, status, error_count, last_error, last_error_code, forward_synced_at, forward_sync_from_at, created_at, updated_at)
        VALUES ${accounts
            .map(account =>
                account.integration.errorCode === null
                    ? `(${account.id}, 'ENABLE_BANKING', 1, 'FORWARD', 'IDLE', 0, NULL, NULL, ${now}, ${now}, ${now}, ${now})`
                    : `(${account.id}, 'ENABLE_BANKING', 1, 'FORWARD', 'FAILED', 1, 'E2E synthetic failure', '${account.integration.errorCode}', ${now}, ${now}, ${now}, ${now})`
            )
            .join(',\n')};

        INSERT INTO accounts (id, created_at, updated_at, icon, "order", title, title_search, type, nature, instrument_id, include_in_net_worth, is_active)
        VALUES (${connectAccount.id}, ${now}, ${now}, 'Wallet', ${connectAccount.id}, '${connectAccount.title}', '${connectAccount.title.toLowerCase()}', 'BANK', 'ASSET', ${eurInstrumentId}, 1, 1);

        INSERT INTO account_balances (account_id, amount, created_at, updated_at)
        VALUES (${connectAccount.id}, -${connectAccount.rowAmount}, ${now}, ${now});

        INSERT INTO transactions (created_at, updated_at, type, title, operated_at, comment, from_account_id, exchange_rate)
        VALUES (${now}, ${now}, 'EXPENSE', 'E2E Manual Purchase', ${connectAccount.lastRowAt}, '', ${connectAccount.id}, 1.0);

        INSERT INTO transaction_entries (created_at, updated_at, type, account_id, category_id, transaction_id, amount)
        VALUES (${now}, ${now}, 'CREDIT', ${connectAccount.id}, NULL, last_insert_rowid(), ${connectAccount.rowAmount});

        COMMIT;
        VACUUM;
        `
    );
};

const generateEnableBankingKey = () => {
    const { privateKey } = generateKeyPairSync('rsa', {
        modulusLength: 2048,
        publicKeyEncoding: { type: 'spki', format: 'pem' },
        privateKeyEncoding: { type: 'pkcs1', format: 'pem' }
    });

    writeFileSync(path.join(outputDirectoryPath, 'e2e00000-0000-4000-8000-0000000000e1.pem.txt'), privateKey);
};

const generateInzhurFixture = () => {
    const targetPath = path.join(outputDirectoryPath, '44-inzhur.db');

    copyFixture(path.join(fixturesDirectoryPath, '01.db'), targetPath);
    runSqlite(targetPath, `
        BEGIN;
        INSERT INTO accounts (id, title, type, instrument_id, external_source, external_id)
        SELECT 1, 'Inzhur Test Card', 'BANK_SYNC', id, 'MONOBANK', 'inzhur-e2e-card' FROM instruments WHERE code = 'UAH';
        INSERT INTO transactions (id, type, title, operated_at, from_account_id, exchange_rate, external_source, external_id)
        VALUES (1, 'EXPENSE', 'ТОВ ІНЖУР КЕПІТАЛ', unixepoch('2026-11-01T12:00:00Z'), 1, 1, 'MONOBANK', 'inzhur-e2e-topup');
        INSERT INTO transaction_entries (transaction_id, account_id, type, amount, external_id)
        VALUES (1, 1, 'CREDIT', 2000000000, 'inzhur-e2e-topup');
        INSERT INTO account_balances (account_id, amount) VALUES (1, -2000000000);
        COMMIT;
    `);
};

const generatePassiveIncomeFixtures = () => {
    const sourcePath = path.join(fixturesDirectoryPath, '52-passive-income-base.db');
    const yieldPath = path.join(outputDirectoryPath, '52-passive-income.db');
    const emptyPath = path.join(outputDirectoryPath, '52-passive-income-empty.db');
    const noon = days => `unixepoch(date('now', 'localtime', '${days >= 0 ? '+' : ''}${days} days') || ' 12:00:00', 'utc')`;
    const noonAgo = column => `unixepoch(date('now', 'localtime', '-' || (${column}) || ' days') || ' 12:00:00', 'utc')`;
    const dayAgo = column => `date('now', '-' || (${column}) || ' days')`;
    const instrument = code => `(SELECT id FROM instruments WHERE code = '${code}')`;
    const entryColumns = 'transaction_id, account_id, category_id, type, amount, exchange_rate, base_instrument_id, base_exchange_rate, base_amount';
    const transactionColumns = 'id, type, title, operated_at, to_account_id, from_account_id, exchange_rate, external_id, yield_kind, yield_source_account_id';
    const settingsSql = `UPDATE settings SET crypto_strict_valuation_version = 1;`;
    const salarySql = `
        INSERT INTO accounts (id, title, title_search, type, nature, instrument_id) VALUES (506, 'E2E Cash', 'e2e cash', 'CASH', 'ASSET', 1);
        INSERT INTO transactions (${transactionColumns}) VALUES (5003, 'ADJUSTMENT', '', ${noon(-400)}, 506, NULL, 1, NULL, NULL, NULL);
        INSERT INTO transaction_entries (${entryColumns}) VALUES (5003, 506, NULL, 'DEBIT', 10000000000, 1, 1, 1, 10000000000);
        WITH RECURSIVE months(m) AS (SELECT 0 UNION ALL SELECT m + 1 FROM months WHERE m < 5)
        INSERT INTO transactions (${transactionColumns})
        SELECT 5100 + m, 'INCOME', 'E2E Salary', ${noonAgo('m * 30 + 3')}, 506, NULL, 1, NULL, NULL, NULL FROM months
        UNION ALL SELECT 5200 + m, 'EXPENSE', 'E2E Rent', ${noonAgo('m * 30 + 5')}, NULL, 506, 1, NULL, NULL, NULL FROM months;
        WITH RECURSIVE months(m) AS (SELECT 0 UNION ALL SELECT m + 1 FROM months WHERE m < 5)
        INSERT INTO transaction_entries (${entryColumns})
        SELECT 5100 + m, 506, 20, 'DEBIT', 3000000000, 1, 1, 1, 3000000000 FROM months
        UNION ALL SELECT 5200 + m, 506, 10, 'CREDIT', 800000000, 1, 1, 1, 800000000 FROM months;
    `;
    const yieldSql = `
        INSERT INTO instruments (id, type, code, name, symbol) VALUES (950, 'FUND', 'E2EREIT', 'E2E REIT Fund', 'E2EREIT');
        INSERT INTO accounts (id, title, title_search, type, nature, instrument_id, interest_rate, deadline, is_active) VALUES
            (501, 'E2E Binance ETH', 'e2e binance eth', 'CRYPTO', 'ASSET', ${instrument('ETH')}, NULL, NULL, 1),
            (502, 'E2E Binance SOL', 'e2e binance sol', 'CRYPTO', 'ASSET', ${instrument('SOL')}, NULL, NULL, 1),
            (503, 'E2E Term Deposit', 'e2e term deposit', 'DEPOSIT', 'ASSET', 1, 12, ${noon(110)}, 1),
            (504, 'E2E Savings Deposit', 'e2e savings deposit', 'DEPOSIT', 'ASSET', 1, 10, NULL, 1),
            (505, 'E2E REIT', 'e2e reit', 'STOCKS', 'ASSET', 950, NULL, NULL, 1),
            (507, 'E2E Closed Deposit', 'e2e closed deposit', 'DEPOSIT', 'ASSET', 1, 9, NULL, 0);
        INSERT INTO transactions (${transactionColumns}) VALUES
            (5001, 'INCOME', 'E2E Opening ETH', ${noon(-400)}, 501, NULL, 1, NULL, NULL, NULL),
            (5002, 'INCOME', 'E2E Opening SOL', ${noon(-400)}, 502, NULL, 1, NULL, NULL, NULL),
            (5004, 'TRANSFER', 'E2E Term deposit', ${noon(-60)}, 503, 506, 1, NULL, NULL, NULL),
            (5005, 'TRANSFER', 'E2E Savings deposit', ${noon(-200)}, 504, 506, 1, NULL, NULL, NULL),
            (5006, 'TRANSFER', 'E2E Closed deposit', ${noon(-300)}, 507, 506, 1, NULL, NULL, NULL),
            (5007, 'INCOME', 'E2E Closed deposit interest', ${noon(-200)}, 507, NULL, 1, NULL, 'INTEREST', NULL),
            (5008, 'TRANSFER', 'E2E Closed deposit payout', ${noon(-150)}, 506, 507, 1, NULL, NULL, NULL),
            (5009, 'INCOME', 'E2E REIT units', ${noon(-300)}, 505, NULL, 1, NULL, NULL, NULL);
        INSERT INTO transaction_entries (${entryColumns}) VALUES
            (5001, 501, NULL, 'DEBIT', 2000000, 1, 1, 2000, 4000000000),
            (5002, 502, NULL, 'DEBIT', 50000000, 1, 1, 150, 7500000000),
            (5004, 506, NULL, 'CREDIT', 1000000000, 1, 1, 1, 1000000000),
            (5004, 503, NULL, 'DEBIT', 1000000000, 1, 1, 1, 1000000000),
            (5005, 506, NULL, 'CREDIT', 2000000000, 1, 1, 1, 2000000000),
            (5005, 504, NULL, 'DEBIT', 2000000000, 1, 1, 1, 2000000000),
            (5006, 506, NULL, 'CREDIT', 500000000, 1, 1, 1, 500000000),
            (5006, 507, NULL, 'DEBIT', 500000000, 1, 1, 1, 500000000),
            (5007, 507, NULL, 'DEBIT', 20000000, 1, 1, 1, 20000000),
            (5008, 507, NULL, 'CREDIT', 520000000, 1, 1, 1, 520000000),
            (5008, 506, NULL, 'DEBIT', 520000000, 1, 1, 1, 520000000),
            (5009, 505, NULL, 'DEBIT', 100000000, 1, 1, 10, 1000000000);
        WITH RECURSIVE days(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM days WHERE n < 90)
        INSERT INTO transactions (${transactionColumns})
        SELECT 6000 + n, 'INCOME', 'ETH staking reward', ${noonAgo('n')}, 501, NULL, 1, 'binance:eth-staking:e2e-' || n, 'STAKING', NULL FROM days;
        WITH RECURSIVE days(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM days WHERE n < 90)
        INSERT INTO transaction_entries (${entryColumns})
        SELECT 6000 + n, 501, NULL, 'DEBIT', 1000, 1, 1, CASE WHEN n BETWEEN 10 AND 13 THEN NULL ELSE 2000 END, 2000000 FROM days;
        WITH RECURSIVE weeks(n) AS (SELECT 0 UNION ALL SELECT n + 1 FROM weeks WHERE n < 12)
        INSERT INTO transactions (${transactionColumns})
        SELECT 7000 + n, 'INCOME', 'SOL earn reward', ${noonAgo('n * 7 + 2')}, 502, NULL, 1, 'binance:earn:e2e-' || n, 'EARN', NULL FROM weeks;
        WITH RECURSIVE weeks(n) AS (SELECT 0 UNION ALL SELECT n + 1 FROM weeks WHERE n < 12)
        INSERT INTO transaction_entries (${entryColumns}) SELECT 7000 + n, 502, NULL, 'DEBIT', 50000, 1, 1, 150, 7500000 FROM weeks;
        WITH RECURSIVE months(m) AS (SELECT 1 UNION ALL SELECT m + 1 FROM months WHERE m < 10)
        INSERT INTO transactions (${transactionColumns})
        SELECT 8000 + m, 'INCOME', 'E2E Savings interest', ${noonAgo('m * 30')}, 504, NULL, 1, NULL, 'INTEREST', NULL FROM months WHERE m <= 6
        UNION ALL SELECT 9000 + m, 'INCOME', 'E2E REIT dividend', ${noonAgo('m * 30 + 1')}, 506, NULL, 1, NULL, 'DIVIDEND', 505 FROM months
        UNION ALL SELECT 9500 + m, 'EXPENSE', 'E2E REIT tax', ${noonAgo('m * 30 + 1')}, NULL, 506, 1, NULL, 'TAX', 505 FROM months;
        WITH RECURSIVE months(m) AS (SELECT 1 UNION ALL SELECT m + 1 FROM months WHERE m < 10)
        INSERT INTO transaction_entries (${entryColumns})
        SELECT 8000 + m, 504, NULL, 'DEBIT', 16400000, 1, 1, 1, 16400000 FROM months WHERE m <= 6
        UNION ALL SELECT 9000 + m, 506, NULL, 'DEBIT', 2500000, 1, 1, 1, 2500000 FROM months
        UNION ALL SELECT 9500 + m, 506, NULL, 'CREDIT', 450000, 1, 1, 1, 450000 FROM months;
        WITH RECURSIVE days(n) AS (SELECT 0 UNION ALL SELECT n + 1 FROM days WHERE n < 400)
        INSERT OR REPLACE INTO instrument_daily_market_prices (instrument_id, quote_instrument_id, price_date, price, source)
        SELECT ${instrument('ETH')}, 1, ${dayAgo('n')}, 2000, 'coingecko.com' FROM days WHERE n NOT BETWEEN 10 AND 16
        UNION ALL SELECT ${instrument('SOL')}, 1, ${dayAgo('n')}, 150, 'coingecko.com' FROM days
        UNION ALL SELECT 950, ${instrument('UAH')}, ${dayAgo('n')}, 400, 'inzhur' FROM days WHERE n % 30 = 0;
        WITH RECURSIVE days(n) AS (SELECT 0 UNION ALL SELECT n + 1 FROM days WHERE n < 400)
        INSERT OR REPLACE INTO historical_exchange_rates (source_instrument_id, target_instrument_id, rate_date, rate)
        SELECT ${instrument('ETH')}, 1, ${dayAgo('n')}, 2000 FROM days WHERE n NOT BETWEEN 10 AND 16
        UNION ALL SELECT ${instrument('SOL')}, 1, ${dayAgo('n')}, 150 FROM days
        UNION ALL SELECT ${instrument('UAH')}, 1, ${dayAgo('n')}, 0.025 FROM days;
        DELETE FROM exchange_rates WHERE base_instrument_id IN (${instrument('ETH')}, ${instrument('SOL')}) AND quote_instrument_id = 1;
        INSERT INTO exchange_rates (source, base_instrument_id, quote_instrument_id, rate) VALUES
            ('coingecko.com', ${instrument('ETH')}, 1, 2000),
            ('coingecko.com', ${instrument('SOL')}, 1, 150);
    `;
    const balancesSql = `
        DELETE FROM account_balances WHERE account_id BETWEEN 501 AND 507;
        INSERT INTO account_balances (account_id, amount)
        SELECT e.account_id, SUM(CASE e.type WHEN 'DEBIT' THEN e.amount ELSE -e.amount END)
        FROM transaction_entries e
        JOIN transactions t ON t.id = e.transaction_id
        WHERE e.account_id BETWEEN 501 AND 507 AND e.deleted_at IS NULL AND t.deleted_at IS NULL
        GROUP BY e.account_id;
    `;

    copyFixture(sourcePath, yieldPath);
    copyFixture(sourcePath, emptyPath);
    runSqlite(emptyPath, `BEGIN; ${settingsSql} ${salarySql} ${balancesSql} COMMIT; VACUUM;`);
    runSqlite(yieldPath, `BEGIN; ${settingsSql} ${salarySql} ${yieldSql} ${balancesSql} COMMIT; VACUUM;`);
};

generateInzhurFixture();
generatePassiveIncomeFixtures();
generateRunwayCryptoFixture();
generateHomeHoldingsFixture();
generateBudgetMultiCurrencyFixture();
generateRecurringFixture();
generateConsolidationFixture();
generateRefundConsolidationFixture();
generateLongPressActionsFixture();
generateMatchingRulesFixture();
generateEditFormLayoutFixture();
generateCategoryTagSuggestionsFixture();
generateDebtSettlementFixture();
generateCategorizeInboxFixture();
generateReceiptScanFixture();
generateBinanceSyncErrorFixture();
generateEnableBankingFixture();
generateEnableBankingKey();
generateListJourneyFixture();

const balanceMismatches = generatedFixturePaths.flatMap(findBalanceMismatches);

if (balanceMismatches.length > 0) {
    throw new Error(`Fixture balances do not match ledger:\n${balanceMismatches.join('\n')}`);
}
