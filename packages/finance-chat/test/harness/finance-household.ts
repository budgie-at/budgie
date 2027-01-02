import {
    Db,
    deriveSeedSyncId,
    BORROWING_CATEGORY_SEED_KEY,
    LENDING_CATEGORY_SEED_KEY,
    LanguageEnum,
    convertToMicroUnits
} from '@budgie/contracts';
import { RecurringRefreshService } from '@budgie/recurring';
import { addDays } from 'date-fns/addDays';
import { format } from 'date-fns/format';
import { getUnixTime } from 'date-fns/getUnixTime';
import { startOfMonth } from 'date-fns/startOfMonth';
import * as Effect from 'effect/Effect';

const configure = Effect.fnUntraced(function* (seed: number) {
    const currencies = ['USD', 'GBP', 'EUR', 'CAD', 'UAH'];
    const languages = Object.values(LanguageEnum);
    if (seed === 143) {
        yield* Db.unsafeRead("INSERT INTO instruments(id,type,name,code,symbol) VALUES(9004,'FIAT','Dong','VND','₫')");
    }
    const [base] = yield* Db.unsafeRead<{ readonly id: number }>('SELECT id FROM instruments WHERE code=?', [
        seed === 143 ? 'VND' : currencies[seed % currencies.length]
    ]);

    yield* Db.unsafeRead('UPDATE settings SET default_instrument_id=?,language=?,show_cents=?,is_runway_crypto_included=?', [
        base.id,
        languages[seed % languages.length],
        seed % 2,
        Number(seed % 3 === 0)
    ]);
    yield* Db.unsafeRead('DELETE FROM historical_exchange_rates');
    yield* Db.unsafeRead("UPDATE categories SET sync_zone='household' WHERE id > 12");
    yield* Db.unsafeRead('UPDATE categories SET title_en=title WHERE id BETWEEN 10 AND 12');

    for (const [id, key] of [
        [100000, LENDING_CATEGORY_SEED_KEY],
        [100001, BORROWING_CATEGORY_SEED_KEY]
    ] as const) {
        yield* Db.unsafeRead("UPDATE categories SET sync_zone='personal',sync_id=?,title_en=title WHERE id=?", [deriveSeedSyncId(key), id]);
    }

    return base.id;
});

const seedAccounts = Effect.fnUntraced(function* (base: number, clock: Date, missing: boolean, random: (limit: number) => number) {
    const past = (days: number) => format(addDays(clock, -days), 'yyyy-MM-dd');
    const [foreign] = yield* Db.unsafeRead<{ readonly id: number }>("SELECT id FROM instruments WHERE code='CHF'");

    yield* Db.unsafeRead(
        'INSERT INTO historical_exchange_rates(source_instrument_id,target_instrument_id,rate_date,rate) VALUES(?,?,?,0.7841),(?,?,?,0.93711)',
        [foreign.id, base, past(400), foreign.id, base, past(35)]
    );
    yield* Db.unsafeRead(
        "INSERT INTO instruments(id,type,name,code,symbol,quote_instrument_id) VALUES(9001,'EQUITY','Example','TST','TST',?),(9002,'CRYPTO','Coin','COI','COI',?)",
        [base, base]
    );
    yield* Db.unsafeRead(
        "INSERT INTO instrument_daily_market_prices(instrument_id,quote_instrument_id,price_date,price,source) VALUES(9001,?,?,53.124,'test'),(9002,?,?,910.189,'test')",
        [base, past(5), base, past(5)]
    );
    yield* Db.unsafeRead("INSERT INTO instruments(id,type,name,code,symbol) VALUES(9003,'FIAT','No quote','XTS','XTS')");
    const accounts = [
        ['Bank', 'BANK', base],
        ['Bank', 'BANK', base],
        ['Safe', 'SAVINGS', foreign.id],
        ['Joint', 'CASH', base],
        ['Loan', 'DEBT', base, 'BORROW', -300],
        ['Shares', 'STOCKS', 9001],
        ['Wallet', 'CRYPTO', 9002],
        ['Closed', 'CASH', base],
        ['Lent', 'DEBT', base, 'LENT', 75],
        ['Instalments', 'DEBT', base, 'INSTALLMENT', -300],
        ...(missing ? [['Unpriced', 'BANK', 9003] as const] : [])
    ] as const;

    for (const [index, [name, type, instrument, debtType = 'BORROW', balance = 0]] of accounts.entries()) {
        yield* Db.unsafeRead(
            'INSERT INTO accounts(id,title,title_search,type,nature,instrument_id,is_active,sync_zone,debt_type,target_balance) VALUES(?,?,?,?,?,?,?,?,?,?)',
            [
                index + 1,
                name,
                name.toLowerCase(),
                type,
                type === 'DEBT' && debtType !== 'LENT' ? 'LIABILITY' : 'ASSET',
                instrument,
                Number(index !== 7),
                index === 3 ? 'household' : 'personal',
                debtType,
                type === 'DEBT' ? convertToMicroUnits(300) : 0
            ]
        );
        yield* Db.unsafeRead('INSERT OR REPLACE INTO account_balances(account_id,amount) VALUES(?,?)', [
            index + 1,
            type === 'DEBT' ? convertToMicroUnits(balance) : random(350000000)
        ]);
    }
});

const seedBudgets = Effect.fnUntraced(function* (base: number, clock: Date, seed: number) {
    const period = ['MONTHLY', 'BIWEEKLY', 'YEARLY', 'WEEKLY'][seed % 4];

    yield* Db.unsafeRead(
        `INSERT INTO budgets(id,name,kind,period,period_start_day,use_last_day_of_month,period_anchor_date,overall_limit,other_limit,instrument_id,updated_at,other_rollover_mode)
        VALUES(1,'Plan','MAIN',?,?,0,?,500000000,100000000,?,400,'SURPLUS'),(2,'Plan','MAIN','MONTHLY',1,0,NULL,200000000,0,?,200,'NONE')`,
        [period, period === 'MONTHLY' ? 12 : 3, getUnixTime(addDays(clock, -30)), base, base]
    );
    for (const [name, offset] of [
        ['Festival', -7],
        ['Future', 7],
        ['Ended', -35]
    ] as const) {
        yield* Db.unsafeRead(
            `INSERT INTO budgets(name,kind,period,period_start_day,use_last_day_of_month,overall_limit,other_limit,instrument_id,tag_id,starts_at,ends_at)
            VALUES(?,'EVENT','MONTHLY',1,0,290000000,0,?,1,?,?)`,
            [name, base, getUnixTime(addDays(clock, offset)), getUnixTime(addDays(clock, offset + 14))]
        );
    }
    yield* Db.unsafeRead(
        'INSERT INTO budget_category_limits(budget_id,category_id,limit_amount) VALUES(1,1001,50000000),(1,1002,20000000)'
    );
    yield* Db.unsafeRead(
        `INSERT INTO budget_period_snapshots(budget_id,period_start,period_end,overall_limit,overall_spent,other_limit,other_spent,is_reconstructed,other_rollover_mode)
        VALUES(1,?,?,500000000,100000000,100000000,70000000,0,'SURPLUS')`,
        [getUnixTime(addDays(clock, -70)), getUnixTime(addDays(clock, -40))]
    );
    yield* Db.unsafeRead(
        "INSERT INTO budget_sinking_funds(budget_id,name,category_id,target_amount,due_at) VALUES(1,'Trip fund',1002,85000000,?)",
        [getUnixTime(addDays(clock, 74))]
    );
    yield* Db.unsafeRead(
        `INSERT INTO recurring_series(merchant_key,kind,period_days,amount,status,user_state,title,last_seen_at,source,cadence_unit,cadence_interval,anchor_date,instrument_id,category_id)
        VALUES('bill','EXPENSE',7,7123456,'ACTIVE','CONFIRMED','Bill',?,'MANUAL','WEEK',1,?,?,1002)`,
        [getUnixTime(clock), getUnixTime(addDays(clock, 2)), base]
    );
    if (seed === 143 || seed === 3) {
        yield* Db.unsafeRead('DELETE FROM budget_category_limits WHERE budget_id=1');
        if (seed === 143) {
            yield* Db.unsafeRead('UPDATE budgets SET other_limit=0 WHERE id=1');
        } else {
            yield* Db.unsafeRead(
                "UPDATE budget_period_snapshots SET other_spent=250000000,other_rollover_mode='SURPLUS_AND_DEFICIT' WHERE budget_id=1"
            );
        }
    }
    if (seed === 1) {
        yield* Db.unsafeRead(`INSERT INTO categories(id,title,title_search,icon) VALUES
            (301,'Books','books','Home'),(302,'Garden','garden','Home'),(303,'Bikes','bikes','Home'),
            (304,'Gifts','gifts','Home'),(305,'Games','games','Home')`);
        yield* Db.unsafeRead(`INSERT INTO budget_category_limits(budget_id,category_id,limit_amount) VALUES
            (1,301,10000000),(1,302,10000000),(1,303,100000000),(1,304,100000000),(1,305,100000000),(1,1005,10000000)`);
        yield* Db.unsafeRead(`INSERT INTO budget_period_category_snapshots(snapshot_id,category_id,limit_amount,spent,rollover_mode)
            SELECT id,302,10000000,30000000,'SURPLUS_AND_DEFICIT' FROM budget_period_snapshots WHERE budget_id=1`);
        yield* Db.unsafeRead("UPDATE recurring_series SET category_id=305 WHERE merchant_key='bill'");
        yield* Db.unsafeRead('UPDATE transaction_entries SET category_id=302 WHERE transaction_id=58');
        for (const id of [303, 304, 305]) {
            const count = id === 303 ? 1 : 5;
            for (let index = 0; index < count; index += 1) {
                const transaction = id * 10 + index;
                yield* Db.unsafeRead(
                    "INSERT INTO transactions(id,type,title,operated_at,from_account_id,exchange_rate) VALUES(?,'EXPENSE','Kiosk',?,1,1)",
                    [transaction, getUnixTime(clock)]
                );
                yield* Db.unsafeRead(
                    "INSERT INTO transaction_entries(transaction_id,type,account_id,amount,category_id) VALUES(?,'CREDIT',1,?,?)",
                    [transaction, convertToMicroUnits(80) / count, id]
                );
            }
        }
    }
    if (seed === 1 || seed === 5) {
        yield* Db.unsafeRead(
            `INSERT INTO recurring_series(merchant_key,kind,period_days,amount,status,user_state,title,last_seen_at,source,cadence_unit,cadence_interval,anchor_date,instrument_id,category_id)
            VALUES('half-cent','EXPENSE',30,1125000,'ACTIVE','CONFIRMED','Half cent',?,'MANUAL','MONTH',1,?,?,1002)`,
            [getUnixTime(clock), getUnixTime(addDays(clock, 17)), base]
        );
        yield* Db.unsafeRead('UPDATE account_balances SET amount = 1125000 WHERE account_id=2');
    }
});

const seedTransactions = Effect.fnUntraced(function* (clock: Date, seed: number, random: (limit: number) => number, base: number) {
    yield* Db.unsafeRead(
        "INSERT INTO categories(id,title,title_search,icon,parent_id) VALUES(1001,'Food','food','Home',NULL),(1002,'Travel','travel','Home',NULL),(1003,'Fruit','fruit','Home',1001),(1004,'Travel','travel','Home',NULL)"
    );
    yield* Db.unsafeRead("UPDATE categories SET title_en='Groceries and meals' WHERE id=1001");
    yield* Db.unsafeRead("INSERT INTO tags(id,title,title_search) VALUES(1,'Work','work'),(2,'Home','home')");
    for (let id = 1; id <= 45; id += 1) {
        const repeated = id <= 6;
        const offset = id <= 12 ? Number(id === 7) : -random(150);
        const date = repeated
            ? new Date(clock.getFullYear(), clock.getMonth() - id + Number(clock.getDate() > 22), 22, 12)
            : addDays(clock, offset);
        const account = id <= 12 ? 1 : 1 + random(4);
        const title = repeated ? 'STREAMBOX' : ['Market', 'Taxi', 'Cafe', 'Rent'][random(4)];
        const income = id > 12 && random(4) === 0;
        const amount = id <= 9 ? convertToMicroUnits(14 - Number(repeated)) : random(80000000) + 10000;
        const split = id === 10 || id === 11;
        const confirmed = account === 3 && (seed % 2 === 1 || id % 2 === 0);

        yield* Db.unsafeRead(
            'INSERT INTO transactions(id,type,title,comment,operated_at,from_account_id,to_account_id,exchange_rate,consolidation_type,deleted_at) VALUES(?,?,?,?,?,?,?,1,?,?)',
            [
                id,
                income ? 'INCOME' : 'EXPENSE',
                title,
                'demo',
                getUnixTime(date),
                income ? null : account,
                income ? account : null,
                split ? 'REFUND' : null,
                id === 45 ? 1 : null
            ]
        );
        yield* Db.unsafeRead(
            'INSERT INTO transaction_entries(type,account_id,category_id,transaction_id,amount,base_instrument_id,base_exchange_rate,base_amount) VALUES(?,?,?,?,?,?,?,?)',
            [
                income ? 'DEBIT' : 'CREDIT',
                account,
                id <= 12 ? 1001 : 1001 + random(4),
                id,
                amount,
                confirmed ? base : null,
                confirmed ? 0.786543 : null,
                confirmed ? Math.round(amount * 0.786543) : null
            ]
        );
        if (split) {
            yield* Db.unsafeRead(
                "INSERT INTO transactions(id,type,title,operated_at,to_account_id,exchange_rate,consolidation_parent_transaction_id) VALUES(?,'INCOME','Refund',?,1,1,?)",
                [id + 100, getUnixTime(date), id]
            );
            yield* Db.unsafeRead(
                "INSERT INTO transaction_entries(type,account_id,category_id,transaction_id,amount,original_transaction_id) VALUES('CREDIT',1,1002,?,3732500,NULL),('DEBIT',1,1001,?,940000,?)",
                [id, id, id + 100]
            );
        }
        if (id % 3 === 0) {
            yield* Db.unsafeRead('INSERT INTO transaction_tags(transaction_id,tag_id) VALUES(?,?)', [id, 1 + random(2)]);
        }
    }
});

const seedEdges = Effect.fnUntraced(function* (clock: Date, missing: boolean, seed: number) {
    const now = getUnixTime(clock);
    yield* Db.unsafeRead(
        `INSERT INTO transactions(id,type,title,comment,operated_at,from_account_id,to_account_id,exchange_rate,sync_zone) VALUES
        (51,'TRANSFER','Own transfer','demo',?,1,2,1,'personal'),
        (52,'TRANSFER','FX transfer','demo',?,1,3,1.3,'personal'),
        (53,'INCOME','Café ÉTÉ ☕','demo',?,NULL,1,1,'personal'),
        (54,'EXPENSE','СпіЛьне 🍐','demo',?,4,NULL,1,'household'),
        (55,'EXPENSE','Micro','demo',?,1,NULL,1,'personal'),
        (56,'EXPENSE','MiXeD Markt 🛒','demo',?,2,NULL,1,'personal'),
        (57,'EXPENSE','Twin A','demo',?,2,NULL,1,'personal'),
        (58,'EXPENSE','Twin B','demo',?,1,NULL,1,'personal')`,
        Array.from({ length: 8 }, () => now)
    );
    yield* Db.unsafeRead(
        `INSERT INTO transaction_entries(transaction_id,type,account_id,amount,category_id,sync_zone) VALUES
        (51,'CREDIT',1,20000000,NULL,'personal'),(51,'DEBIT',2,20000000,NULL,'personal'),
        (52,'CREDIT',1,10000000,NULL,'personal'),(52,'DEBIT',3,13000000,NULL,'personal'),(52,'FEE',1,1111111,1002,'personal'),
        (53,'DEBIT',1,?,1003,'personal'),(54,'CREDIT',4,9700000,1003,'household'),
        (55,'CREDIT',1,1,1001,'personal'),(56,'CREDIT',2,5115000,NULL,'personal'),
        (57,'CREDIT',2,46000000,1001,'personal'),(58,'CREDIT',1,46000000,1002,'personal')`,
        [convertToMicroUnits(seed % 3 === 0 ? 3000000 : 180)]
    );
    yield* Db.unsafeRead('INSERT INTO transaction_tags(transaction_id,tag_id) VALUES(53,1),(54,2),(56,1),(57,1),(58,2)');
    if (missing) {
        yield* Db.unsafeRead(
            "INSERT INTO transactions(id,type,title,comment,operated_at,from_account_id,exchange_rate) VALUES(59,'EXPENSE','No rate','demo',?,11,1)",
            [now]
        );
        yield* Db.unsafeRead(
            "INSERT INTO transaction_entries(transaction_id,type,account_id,amount,category_id) VALUES(59,'CREDIT',11,23670000,1001)"
        );
    }
    for (const [index, title] of [
        'ΑΘΉΝΑ ȘȚ Ẃ',
        'αθήνα șț ẃ',
        'Straße',
        'Strasse',
        'L’Atelier',
        "L'Atelier",
        'ŻÓŁĆ ŠŽ',
        'żółć šž',
        'Cafe',
        'Cafe\u00A0',
        ...(seed === 5 ? ['ТҮРКІСТАН', 'Түркістан', 'NƯỚC', 'Nước', '𐐨𐐩𐐪𐐫', 'Ꙁ Shop', 'ƏΣ', 'əς', 'AΣ\u0301B', 'aσ\u0301b'] : [])
    ].entries()) {
        yield* Db.unsafeRead(
            "INSERT INTO transactions(id,type,title,operated_at,from_account_id,exchange_rate) VALUES(?,'EXPENSE',?,?,1,1)",
            [70 + index, title, now]
        );
        yield* Db.unsafeRead(
            "INSERT INTO transaction_entries(transaction_id,type,account_id,amount,category_id) VALUES(?,'CREDIT',1,?,1002)",
            [70 + index, convertToMicroUnits([5000, 3000, 5000, 3000][index - 10] ?? 110 + index)]
        );
    }
    for (const [id, refund] of [
        [61, 13],
        [62, 21],
        [63, 7]
    ] as const) {
        const date = id === 63 ? getUnixTime(addDays(startOfMonth(clock), -1)) : now;
        yield* Db.unsafeRead(
            "INSERT INTO transactions(id,type,title,operated_at,from_account_id,exchange_rate,consolidation_type) VALUES(?,'EXPENSE','Shop',?,1,1,'REFUND')",
            [id, date]
        );
        yield* Db.unsafeRead(
            "INSERT INTO transactions(id,type,title,operated_at,to_account_id,exchange_rate,consolidation_parent_transaction_id) VALUES(?,'INCOME','Refund',?,1,1,?)",
            [id + 100, now, id]
        );
        yield* Db.unsafeRead(
            "INSERT INTO transaction_entries(type,account_id,category_id,transaction_id,amount,original_transaction_id) VALUES('CREDIT',1,1001,?,13000000,NULL),('DEBIT',1,1001,?,?,?)",
            [id, id, convertToMicroUnits(refund), id + 100]
        );
    }
});

const seedPortfolio = Effect.fnUntraced(function* (seed: number, clock: Date, base: number) {
    if (seed === 270) {
        yield* Db.unsafeRead('UPDATE transactions SET operated_at=? WHERE id=51', [
            getUnixTime(new Date(clock.getFullYear(), clock.getMonth() - 10, 5))
        ]);
    }
    if (seed === 6) {
        const now = getUnixTime(clock);
        yield* Db.unsafeRead('UPDATE transactions SET from_account_id=5 WHERE id=62');
        yield* Db.unsafeRead("UPDATE transaction_entries SET account_id=5 WHERE transaction_id=62 AND type='CREDIT'");
        yield* Db.unsafeRead('UPDATE categories SET is_system_category=1,sync_id=NULL WHERE id=1003');
        yield* Db.unsafeRead(
            `INSERT INTO accounts(id,title,title_search,type,nature,instrument_id,include_in_net_worth,parent_id,deleted_at)
            VALUES(21,'Fund','fund','STOCKS','ASSET',?,0,NULL,NULL),(22,'Linked','linked','CASH','ASSET',?,1,1,NULL),
            (23,'Removed','removed','CASH','ASSET',?,1,NULL,1)`,
            [base, base, base]
        );
        yield* Db.unsafeRead('INSERT INTO account_balances(account_id,amount) VALUES(21,19000000),(22,10000000),(23,99000000)');
        yield* Db.unsafeRead(
            `INSERT INTO transactions(id,type,title,operated_at,from_account_id,to_account_id,exchange_rate) VALUES
            (80,'INCOME','Dividend',?,NULL,1,1),(81,'INCOME','Borrowed',?,NULL,2,1),
            (82,'EXPENSE','Instalment',?,1,NULL,1),(83,'DEBT','Settlement',?,1,5,1),
            (84,'ADJUSTMENT','Reconcile',?,1,NULL,1),(85,'EXPENSE','Removed purchase',?,1,NULL,1),
            (86,'EXPENSE','Deleted account',?,23,NULL,1),(87,'EXPENSE','Child',?,22,NULL,1),
            (88,'EXPENSE','Before sync',?,4,NULL,1),(89,'EXPENSE','',?,1,NULL,1)`,
            Array.from({ length: 10 }, () => now)
        );
        yield* Db.unsafeRead("UPDATE transactions SET fund_account_id=21,yield_kind='DISTRIBUTION' WHERE id=80");
        yield* Db.unsafeRead("UPDATE transactions SET needs_embedding=1,comment='Pending comment' WHERE id=89");
        yield* Db.unsafeRead('UPDATE transactions SET consolidation_parent_transaction_id=88 WHERE id=87');
        yield* Db.unsafeRead("UPDATE transactions SET consolidation_type='MANUAL_EXPENSE_DUPLICATE' WHERE id=88");
        yield* Db.unsafeRead(`INSERT INTO transaction_entries(transaction_id,type,account_id,amount,category_id) VALUES
            (80,'DEBIT',1,22000000,1003),(81,'DEBIT',2,37000000,1003),(82,'CREDIT',1,33000000,1001),
            (83,'CREDIT',1,44000000,NULL),(83,'DEBIT',5,44000000,NULL),(84,'CREDIT',1,56000000,1002),
            (85,'CREDIT',1,60000000,1002),(86,'CREDIT',23,65000000,1004),(87,'CREDIT',22,73000000,1003),
            (88,'CREDIT',4,79000000,1003),(89,'CREDIT',1,89000000,NULL),(89,'CREDIT',1,34000000,200000),
            (89,'CREDIT',1,35000000,300000)`);
        yield* Db.unsafeRead('UPDATE transaction_entries SET deleted_at=1 WHERE transaction_id=85');
        yield* Db.unsafeRead(
            "INSERT INTO transaction_entries(transaction_id,type,account_id,amount,kind) VALUES(82,'DEBIT',10,33000000,'DEBT_SETTLEMENT')"
        );
        yield* Db.unsafeRead(
            `INSERT INTO debt_events(debt_account_id,transaction_id,direction,source,operated_at,amount,deleted_at) VALUES
            (5,81,'OPEN','INCOME_ATTACHMENT',?,37000000,NULL),(5,83,'CLOSE','TRANSFER',?,44000000,NULL),
            (10,82,'CLOSE','TRANSFER',?,33000000,NULL),(5,80,'OPEN','MANUAL',?,22000000,1)`,
            [now, now, now, now]
        );
        yield* Db.unsafeRead("INSERT INTO tags(id,title,title_search,deleted_at) VALUES(4,'Archived tag','archived tag',1)");
        yield* Db.unsafeRead('INSERT INTO transaction_tags(transaction_id,tag_id) VALUES(88,4),(88,1),(89,2)');
        yield* Db.unsafeRead('UPDATE categories SET deleted_at=1 WHERE id=1004');
        yield* Db.unsafeRead(
            "INSERT INTO categories(id,title,title_search,icon) VALUES(1006,'North fares','north fares','Home'),(1007,'South fares','south fares','Home')"
        );
        yield* Db.unsafeRead('UPDATE transaction_entries SET category_id=1007 WHERE transaction_id=84');
        yield* Db.unsafeRead("UPDATE budgets SET limit_source='INCOME_RECEIVED' WHERE id=1");
        yield* Db.unsafeRead('UPDATE accounts SET installment_count=6 WHERE id=10');
        yield* Db.unsafeRead(
            "INSERT INTO debt_events(debt_account_id,direction,source,operated_at,amount) VALUES(10,'OPEN','OPENING',?,300000000)",
            [getUnixTime(addDays(clock, -34))]
        );
        yield* Db.unsafeRead(
            "INSERT INTO transaction_entries(transaction_id,type,account_id,amount,kind) VALUES(58,'DEBIT',10,46000000,'DEBT_SETTLEMENT')"
        );
        yield* Db.unsafeRead("UPDATE transactions SET external_source='MONOBANK' WHERE id=82");
        yield* Db.unsafeRead(
            'UPDATE accounts SET target_base_instrument_id=?,target_base_amount=290000000,target_base_exchange_rate=1 WHERE id=9',
            [base]
        );
        yield* Db.unsafeRead(
            'UPDATE debt_events SET base_instrument_id=?,base_amount=36000000,base_exchange_rate=1 WHERE transaction_id=81',
            [base]
        );
    }
    if (seed === 215) {
        const now = getUnixTime(clock);
        const [foreign] = yield* Db.unsafeRead<{ readonly id: number }>("SELECT id FROM instruments WHERE code='CHF'");
        yield* Db.unsafeRead("UPDATE accounts SET type='DEPOSIT' WHERE id=3");
        yield* Db.unsafeRead(
            'UPDATE transaction_entries SET base_instrument_id=?,base_amount=1234555,base_exchange_rate=NULL WHERE transaction_id=53',
            [base]
        );
        yield* Db.unsafeRead("UPDATE accounts SET type='CRYPTO_SYNC' WHERE id=7");
        yield* Db.unsafeRead("UPDATE accounts SET type='BANK_SYNC',external_id='synthetic',external_source='MONOBANK' WHERE id=1");
        yield* Db.unsafeRead("UPDATE accounts SET external_id='synthetic',external_source='MONOBANK' WHERE id=8");
        yield* Db.unsafeRead(
            "INSERT INTO bank_syncs(account_id,provider,mode,setup_balance) VALUES(1,'MONOBANK','BACKWARD',90123456),(2,'MONOBANK','FORWARD',94567890)"
        );
        yield* Db.unsafeRead(
            'INSERT INTO exchange_rates(base_instrument_id,quote_instrument_id,rate,created_at,deleted_at) VALUES(?,?,1.1,1,NULL),(?,?,1.2,2,NULL)',
            [base, foreign.id, foreign.id, base]
        );
        yield* Db.unsafeRead("UPDATE transactions SET to_account_id=3,yield_kind='INTEREST' WHERE id=53");
        yield* Db.unsafeRead('UPDATE transaction_entries SET account_id=3 WHERE transaction_id=53');
        yield* Db.unsafeRead(
            'UPDATE transaction_entries SET base_instrument_id=?,base_amount=NULL,base_exchange_rate=1.2 WHERE transaction_id=57',
            [base]
        );
        yield* Db.unsafeRead('UPDATE accounts SET instrument_id=? WHERE id=8', [foreign.id]);
        yield* Db.unsafeRead('UPDATE transactions SET from_account_id=7 WHERE id=56');
        yield* Db.unsafeRead(
            'UPDATE transaction_entries SET account_id=7,base_instrument_id=?,base_amount=4000000 WHERE transaction_id=56',
            [base]
        );
        yield* Db.unsafeRead('UPDATE transactions SET from_account_id=8 WHERE id=57');
        yield* Db.unsafeRead('UPDATE transaction_entries SET account_id=8 WHERE transaction_id=57');
        yield* Db.unsafeRead("UPDATE budgets SET period='MONTHLY',use_last_day_of_month=1,limit_source='INCOME_EXPECTED' WHERE id=1");
        yield* Db.unsafeRead('UPDATE budgets SET deleted_at=1 WHERE id=2');
        yield* Db.unsafeRead("UPDATE budgets SET instrument_id=? WHERE name='Festival'", [foreign.id]);
        yield* Db.unsafeRead('UPDATE budget_category_limits SET deleted_at=1 WHERE category_id=1002');
        yield* Db.unsafeRead("UPDATE recurring_series SET cadence_interval=2 WHERE merchant_key='bill'");
        yield* Db.unsafeRead(
            `INSERT INTO recurring_series(merchant_key,kind,period_days,amount,status,user_state,title,last_seen_at,source,cadence_unit,cadence_interval,anchor_date,instrument_id,category_id,ends_at,deleted_at)
            VALUES('wage','INCOME',30,120000000,'ACTIVE','CONFIRMED','Salary',?,'MANUAL','MONTH',1,?,?,1003,NULL,NULL),
            ('club','EXPENSE',365,155555555,'ACTIVE','CONFIRMED','Club',?,'MANUAL','YEAR',1,?,?,1002,NULL,NULL),
            ('ended','EXPENSE',30,60000000,'ENDED','CONFIRMED','Ended',?,'MANUAL','MONTH',1,?,?,1001,?,NULL),
            ('dismissed','EXPENSE',7,70000000,'ACTIVE','DISMISSED','Dismissed',?,'MANUAL','WEEK',1,?,?,1001,NULL,NULL),
            ('removed','EXPENSE',7,80000000,'ACTIVE','CONFIRMED','Deleted',?,'MANUAL','WEEK',1,?,?,1001,NULL,1)`,
            [now, now, base, now, now, foreign.id, now, now, base, now - 1, now, now, base, now, now, base]
        );
    }
    if (seed === 270) {
        yield* Db.unsafeRead(
            "INSERT INTO exchange_rates(base_instrument_id,quote_instrument_id,rate) SELECT ?,id,1.12 FROM instruments WHERE code='CHF'",
            [base]
        );
        yield* Db.unsafeRead(
            "INSERT INTO exchange_rates(base_instrument_id,quote_instrument_id,rate,deleted_at) SELECT id,?,1.3,1 FROM instruments WHERE code='CHF'",
            [base]
        );
        yield* Db.unsafeRead('UPDATE transactions SET from_account_id=7 WHERE id=58');
        yield* Db.unsafeRead('UPDATE transaction_entries SET account_id=7 WHERE transaction_id=58');
        yield* Db.unsafeRead('UPDATE transaction_entries SET account_id=3 WHERE original_transaction_id=163');
        yield* Db.unsafeRead('UPDATE transactions SET to_account_id=3 WHERE id=163');
        yield* Db.unsafeRead('UPDATE transactions SET operated_at=? WHERE id=58', [getUnixTime(addDays(startOfMonth(clock), -2))]);
        yield* Db.unsafeRead('INSERT INTO exchange_rates(base_instrument_id,quote_instrument_id,rate) VALUES(9002,?,1.4)', [base]);
        yield* Db.unsafeRead('UPDATE accounts SET include_in_net_worth=0 WHERE id=2');
        yield* Db.unsafeRead("UPDATE settings SET cloud_user_record_name='owner'");
        yield* Db.unsafeRead("UPDATE accounts SET sync_id='joint' WHERE id=4");
        yield* Db.unsafeRead(`INSERT INTO sync_record(sync_zone,sync_id,record_type,payload) VALUES
            ('household','joint','Account','{"encryptedFields":{"ownerId":"owner"}}'),
            ('FAMILY','owner/member','Member','{"member":"family"}'),
            ('OWN','sharing','Sharing','{"bank":[{"member":"family"}]}')`);
        yield* Db.unsafeRead("UPDATE accounts SET sync_id='bank' WHERE id=1");
        yield* Db.unsafeRead("UPDATE budgets SET sync_zone='household' WHERE id=1");
    }
    if (seed === 3) {
        yield* Db.unsafeRead('DELETE FROM account_balances WHERE account_id=2');
        yield* Db.unsafeRead(
            'UPDATE historical_exchange_rates SET source_instrument_id=target_instrument_id,target_instrument_id=source_instrument_id'
        );
        yield* Db.unsafeRead(
            "INSERT INTO bank_syncs(account_id,provider,mode,setup_balance,deleted_at) VALUES(2,'MONOBANK','BACKWARD',123000000,1)"
        );
        yield* Db.unsafeRead('UPDATE budget_sinking_funds SET funded_amount=68000000,repeat_every_months=3,due_at=?', [getUnixTime(clock)]);
    }
    if (seed === 5) {
        yield* Db.unsafeRead(
            "INSERT INTO categories(id,title,title_search,title_tags,icon) VALUES(1006,'Food & fun','food & fun','fun food,hiddenalias','Home')"
        );
        yield* Db.unsafeRead("INSERT INTO tags(id,title,title_search,title_tags) VALUES(4,'Art & sky','art & sky','sky art,hiddenalias')");
        yield* Db.unsafeRead('UPDATE transaction_entries SET category_id=1006 WHERE transaction_id=80');
        yield* Db.unsafeRead("INSERT INTO tags(id,title,title_search,title_en) VALUES(5,'Day & tea','day & tea','tea day')");
        yield* Db.unsafeRead('INSERT INTO transaction_tags(transaction_id,tag_id) VALUES(82,4),(81,5)');
        yield* Db.unsafeRead("UPDATE budgets SET name='ԱՄԱՌ' WHERE name='Festival'");
    }
    if (seed === 7) {
        yield* Db.unsafeRead('UPDATE transactions SET from_account_id=3 WHERE id=61');
        yield* Db.unsafeRead('UPDATE transactions SET to_account_id=11 WHERE id=161');
        yield* Db.unsafeRead(
            "UPDATE transaction_entries SET account_id=CASE type WHEN 'CREDIT' THEN 3 ELSE 11 END WHERE transaction_id=61"
        );
    }
    if (seed === 7 || seed === 105) {
        yield* Db.unsafeRead(
            "UPDATE recurring_series SET instrument_id=9003,cadence_unit='MONTH',anchor_date=? WHERE merchant_key='bill'",
            [getUnixTime(addDays(clock, seed === 7 ? 2 : 17))]
        );
    }
});

export const seedFinanceHousehold = Effect.fnUntraced(function* (seed: number, clock: Date, random: (limit: number) => number) {
    const base = yield* configure(seed);

    const detection = yield* RecurringRefreshService;
    if (seed === 0) {
        yield* detection.detect(clock);

        return;
    }
    const missing = seed % 7 === 0;

    yield* seedAccounts(base, clock, missing, random);
    if (seed === 1 || seed === 5) {
        yield* Db.unsafeRead(
            "UPDATE accounts SET instrument_id=(SELECT id FROM instruments WHERE code='CHF'),target_balance=CASE id WHEN 5 THEN 300010000 ELSE 300095644 END WHERE id IN (5,10)"
        );
    }
    if (seed === 143) {
        const [bitcoin] = yield* Db.unsafeRead<{ readonly id: number }>("SELECT id FROM instruments WHERE code='BTC'");

        yield* Db.unsafeRead('UPDATE instruments SET quote_instrument_id=? WHERE id=?', [base, bitcoin.id]);
        yield* Db.unsafeRead('DELETE FROM instrument_daily_market_prices WHERE instrument_id=?', [bitcoin.id]);
        yield* Db.unsafeRead(
            "INSERT INTO instrument_daily_market_prices(instrument_id,quote_instrument_id,price_date,price,source) VALUES(?,?,?,2500000000,'test')",
            [bitcoin.id, base, format(clock, 'yyyy-MM-dd')]
        );
        yield* Db.unsafeRead('UPDATE accounts SET instrument_id=? WHERE id=7', [bitcoin.id]);
        yield* Db.unsafeRead('UPDATE account_balances SET amount=1000000 WHERE account_id=7');
    }
    if (seed === 2) {
        yield* Db.unsafeRead('UPDATE accounts SET instrument_id=9003 WHERE id=5');
        yield* Db.unsafeRead('UPDATE account_balances SET amount=0 WHERE account_id=5');
    }
    yield* seedTransactions(clock, seed, random, base);
    yield* seedEdges(clock, missing, seed);
    yield* Db.unsafeRead("UPDATE accounts SET sync_zone='shared:other' WHERE id=8");
    yield* Db.unsafeRead("INSERT INTO tags(id,title,title_search,sync_zone) VALUES(3,'Guest','guest','shared:other')");
    yield* Db.unsafeRead("INSERT INTO categories(id,title,title_search,icon) VALUES(1005,'Décor','décor','Home')");
    if (seed === 1) {
        yield* Db.unsafeRead("UPDATE transactions SET title='  Twin A  ' WHERE id=57");
        yield* Db.unsafeRead("UPDATE transaction_entries SET amount=300000000 WHERE transaction_id=52 AND type='FEE'");
    }
    if (seed === 1 || seed === 4) {
        yield* Db.unsafeRead(
            "INSERT INTO transaction_entries(transaction_id,type,account_id,amount,category_id) VALUES(57,'FEE',2,100000000,1001)"
        );
    }
    if (seed === 5) {
        yield* Db.unsafeRead('UPDATE transactions SET from_account_id=3 WHERE id=61');
        yield* Db.unsafeRead('UPDATE transactions SET to_account_id=3 WHERE id=161');
        yield* Db.unsafeRead('UPDATE transaction_entries SET account_id=3 WHERE transaction_id=61');
        yield* Db.unsafeRead(
            "UPDATE transaction_entries SET base_instrument_id=?,base_exchange_rate=1,base_amount=amount WHERE transaction_id=61 AND type='CREDIT'",
            [base]
        );
    }
    if (seed !== 4) {
        yield* Db.unsafeRead("UPDATE categories SET sync_zone='household' WHERE title='Restaurants & Cafes'");
    }
    const names =
        [
            ['Restaurant', 'Restaurants'],
            ['Restaurants'],
            ['Restaurants & Cafes'],
            ['Restaurants', 'Restaurants & Cafés'],
            ['Restaurant rewards'],
            ['Restaurants', 'Restaurants'],
            ['Restaurant'],
            ['Restaurants'],
            ['Restaurants']
        ].at(seed % 9) ?? [];
    for (const [index, name] of names.entries()) {
        yield* Db.unsafeRead("INSERT INTO categories(id,title,title_en,title_search,icon) VALUES(?,?,?,?,'Home')", [
            1010 + index,
            name,
            name,
            name.toLowerCase()
        ]);
    }
    if (seed === 2 || seed === 4) {
        const name = seed === 2 ? 'Ресторани' : 'Restaurantes';
        yield* Db.unsafeRead("INSERT INTO categories(id,title,title_search,icon) VALUES(1020,?,?,'Home')", [name, name.toLowerCase()]);
        yield* Db.unsafeRead('UPDATE transaction_entries SET category_id=1020 WHERE transaction_id=55');
    }
    if (seed === 6 || seed === 1 || seed === 215) {
        yield* Db.unsafeRead('UPDATE transactions SET title=? WHERE id=55', [seed === 215 ? 'Restaurants' : 'Restaurant']);
    }

    if (seed === 270) {
        const title = `Kids  <&>\u200B care\u0007${' 🧸'.repeat(40)}`;
        yield* Db.unsafeRead("INSERT INTO categories(id,title,title_search,icon) VALUES(1030,?,?,'Home')", [title, title.toLowerCase()]);
        yield* Db.unsafeRead('UPDATE transactions SET title=? WHERE id=55', [`Twin  <B>${' 🧸'.repeat(40)}`]);
        yield* Db.unsafeRead('UPDATE transaction_entries SET category_id=1030,amount=900000000 WHERE transaction_id=55');
    }

    yield* seedBudgets(base, clock, seed);
    yield* seedPortfolio(seed, clock, base);
    if (seed % 2 === 0) {
        yield* Db.unsafeRead('UPDATE transaction_entries SET id=100000-id WHERE transaction_id IN (10,11,51,52,57,61,62,63)');
    }
    if (seed === 4) {
        yield* Db.unsafeRead(
            "UPDATE transactions SET title=CASE id WHEN 57 THEN 'Coffee Central 東京' ELSE 'Coffee Central London' END WHERE id IN (57,58)"
        );
    }
    yield* detection.detect(clock);
});
