import { Db, LanguageEnum, convertToMicroUnits } from '@budgie/contracts';
import { RecurringRefreshService } from '@budgie/recurring';
import { addDays } from 'date-fns/addDays';
import { getUnixTime } from 'date-fns/getUnixTime';
import * as Effect from 'effect/Effect';

const configure = Effect.fnUntraced(function* (seed: number) {
    const currencies = ['USD', 'GBP', 'EUR', 'CAD', 'UAH'];
    const languages = Object.values(LanguageEnum);
    const [base] = yield* Db.unsafeRead<{ readonly id: number }>('SELECT id FROM instruments WHERE code=?', [
        currencies[seed % currencies.length]
    ]);

    yield* Db.unsafeRead('UPDATE settings SET default_instrument_id=?,language=?,show_cents=?,is_runway_crypto_included=?', [
        base.id,
        languages[seed % languages.length],
        seed % 2,
        Number(seed % 3 === 0)
    ]);
    yield* Db.unsafeRead('DELETE FROM historical_exchange_rates');
    yield* Db.unsafeRead("UPDATE categories SET sync_zone='household'");

    return base.id;
});

const seedAccounts = Effect.fnUntraced(function* (base: number, random: (limit: number) => number) {
    const [foreign] = yield* Db.unsafeRead<{ readonly id: number }>("SELECT id FROM instruments WHERE code='CHF'");

    yield* Db.unsafeRead(
        "INSERT INTO historical_exchange_rates(source_instrument_id,target_instrument_id,rate_date,rate) VALUES(?,?,'2025-01-03',0.7841),(?,?,'2026-02-01',0.93711)",
        [foreign.id, base, foreign.id, base]
    );
    yield* Db.unsafeRead(
        "INSERT INTO instruments(id,type,name,code,symbol,quote_instrument_id) VALUES(9001,'EQUITY','Example','TST','TST',?),(9002,'CRYPTO','Coin','COI','COI',?)",
        [base, base]
    );
    yield* Db.unsafeRead(
        "INSERT INTO instrument_daily_market_prices(instrument_id,quote_instrument_id,price_date,price,source) VALUES(9001,?,'2026-03-01',53.124,'test'),(9002,?,'2026-03-01',910.189,'test')",
        [base, base]
    );
    const accounts = [
        ['Bank', 'BANK', base],
        ['Bank', 'BANK', base],
        ['Safe', 'SAVINGS', foreign.id],
        ['Joint', 'CASH', base],
        ['Loan', 'DEBT', base],
        ['Shares', 'STOCKS', 9001],
        ['Wallet', 'CRYPTO', 9002],
        ['Closed', 'CASH', base]
    ] as const;

    for (const [index, [name, type, instrument]] of accounts.entries()) {
        yield* Db.unsafeRead(
            'INSERT INTO accounts(id,title,title_search,type,nature,instrument_id,is_active,sync_zone,debt_type,target_balance) VALUES(?,?,?,?,?,?,?,?,?,?)',
            [
                index + 1,
                name,
                name.toLowerCase(),
                type,
                type === 'DEBT' ? 'LIABILITY' : 'ASSET',
                instrument,
                Number(index !== 7),
                index === 3 ? 'household' : 'personal',
                'BORROW',
                type === 'DEBT' ? convertToMicroUnits(300) : 0
            ]
        );
        yield* Db.unsafeRead('INSERT OR REPLACE INTO account_balances(account_id,amount) VALUES(?,?)', [
            index + 1,
            index === 4 ? convertToMicroUnits(-300) : random(350000000)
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
});

const seedTransactions = Effect.fnUntraced(function* (clock: Date, seed: number, random: (limit: number) => number, base: number) {
    yield* Db.unsafeRead(
        "INSERT INTO categories(id,title,title_search,icon,parent_id) VALUES(1001,'Food','food','Home',NULL),(1002,'Travel','travel','Home',NULL),(1003,'Fruit','fruit','Home',1001),(1004,'Travel','travel','Home',NULL)"
    );
    yield* Db.unsafeRead("INSERT INTO tags(id,title,title_search) VALUES(1,'Work','work'),(2,'Home','home')");
    for (let id = 1; id <= 45; id += 1) {
        const repeated = id <= 6;
        const offset = id <= 12 ? Number(id === 7) : -random(150);
        const date = repeated ? new Date(clock.getFullYear(), clock.getMonth() - id, 22, 12) : addDays(clock, offset);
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

export const seedFinanceHousehold = Effect.fnUntraced(function* (seed: number, clock: Date, random: (limit: number) => number) {
    const base = yield* configure(seed);

    if (seed === 0) {
        return;
    }
    yield* seedAccounts(base, random);
    yield* seedTransactions(clock, seed, random, base);
    yield* seedBudgets(base, clock, seed);
    const detection = yield* RecurringRefreshService;
    yield* detection.detect(clock);
});
