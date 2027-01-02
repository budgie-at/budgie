import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { convertToMicroUnits, Db, LanguageEnum } from '@budgie/contracts';
import { RecurringRefreshService } from '@budgie/recurring';
import { expect, it } from '@effect/vitest';
import { addDays } from 'date-fns/addDays';
import { format } from 'date-fns/format';
import * as Config from 'effect/Config';
import * as Duration from 'effect/Duration';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Option from 'effect/Option';
import * as Schema from 'effect/Schema';
import * as TestClock from 'effect/testing/TestClock';

import { isDefined, isNotEmptyString } from '@rnw-community/shared';

import { financeQueryPortsLayer } from '../../app/src/finance-chat/layer/finance-query-ports.layer';
import { FinanceHouseholdService } from '../../app/src/finance-chat/service/finance-household.service';
import { compareFinanceFacts } from '../../app/src/finance-chat/utils/compare-finance-facts.util';
import { prepareFinanceComparison } from '../../app/src/finance-chat/utils/prepare-finance-comparison.util';
import { FinanceInsightRequest } from '../src/engine/constant/finance-insight-request.constant';
import { FinanceChatToolEnum } from '../src/engine/enum/finance-chat-tool.enum';
import { FinanceInsightKindEnum } from '../src/engine/enum/finance-insight-kind.enum';
import { FinancePeriodEnum } from '../src/engine/enum/finance-period.enum';
import { FinanceToolRejectionEnum } from '../src/engine/enum/finance-tool-rejection.enum';
import { FinanceToolset } from '../src/engine/service/finance-toolset.service';
import { getFinanceCurrencyUnits } from '../src/engine/utils/get-finance-currency-units.util';
import { hasSupportedFinanceScenario } from '../src/engine/utils/has-supported-finance-scenario.util';
import { normalizeFinanceToolArguments } from '../src/engine/utils/normalize-finance-tool-arguments.util';
import { financeToolsetLayer } from '../src/tool/layer/finance-toolset.layer';
import { FinanceChatHostConfig } from '../src/tool/service/finance-chat-host-config.service';

import { seedFinanceHousehold } from './harness/finance-household';
import { TestDbLayer } from './test-context';

import type { FinanceHousehold } from '../../app/src/finance-chat/interface/finance-household.type';
import type { FinanceInsightRequestType } from '../src/engine/interface/finance-insight-request.type';

const toolsLayer = financeToolsetLayer.pipe(
    Layer.provide([
        financeQueryPortsLayer,
        Layer.succeed(FinanceChatHostConfig, {
            defaultInstrument: { id: 1, code: 'USD', symbol: '$' },
            defaultDecimalPlaces: 2
        })
    ])
);

const compile = Effect.fnUntraced(function* (benchmark: boolean) {
    const compiler = yield* Config.String('CXX').pipe(Config.withDefault('c++'));
    const directory = yield* Effect.acquireRelease(
        Effect.sync(() => mkdtempSync(join(tmpdir(), 'finance-'))),
        path =>
            Effect.sync(() => {
                rmSync(path, { recursive: true, force: true });
            })
    );
    const binary = join(directory, 'engine');
    const compilation = yield* Effect.acquireRelease(
        Effect.sync(() =>
            Bun.spawn(
                [
                    compiler,
                    '-std=c++17',
                    '-ffp-contract=off',
                    '-Wall',
                    '-Wextra',
                    '-Werror',
                    ...(benchmark ? ['-O2'] : ['-O0', '-fsanitize=address,undefined', '-fno-sanitize-recover=all']),
                    '-Icpp',
                    'tests/run_tool_json.cpp',
                    '-o',
                    binary
                ],
                { cwd: join(import.meta.dirname, '../../finance-engine'), stderr: 'inherit' }
            )
        ),
        child =>
            Effect.sync(() => {
                if (child.exitCode === null) {
                    child.kill();
                }
            })
    );

    return { binary, exit: Effect.promise(() => compilation.exited) };
});

const checkScenarios = (binary: string) => {
    const questions: Record<LanguageEnum, readonly string[]> = {
        [LanguageEnum.EN]: [
            'Can I afford €1,000,000?',
            'Can I afford 200?',
            'I’m buying a PS5 for €200',
            '€200 every 2 weeks',
            '€200k',
            '200 Canadian dollars',
            '€200 for 12 months',
            '€200 per month',
            'Save €200 by Friday',
            'Save €200 in 12 months',
            'How long until I’ve saved €200?',
            '€200 GEL',
            '€200 gel',
            '€1,000,000.50',
            '€1,00,000',
            '€200 — million',
            'Can I afford €200‒million?',
            'Can I afford €200 for . months?',
            'Can I afford €200\u205Fmillion?',
            'Can I afford €200−million?',
            'Can I afford €200-—million?',
            '€200⸺ million',
            '€200𐺭million',
            '€200📱',
            '€200 million𐐨',
            '€200 million۱',
            'ЄЄ73 €200',
            'ＦＦ73 €200',
            '200֏',
            '200ſ$',
            '200K$'
        ],
        [LanguageEnum.DE]: [
            'Kann ich mir 1.000.000 € leisten?',
            'Preis 200?',
            'Kostet 200?',
            '200 € alle 2 Wochen',
            '200 € täglich',
            '200 Mio. €',
            '200 Franken',
            '200 € im Monat',
            '200 € bis Mai sparen',
            '200 € in 12 Monaten sparen',
            'Wie lange bis ich 200 € habe?',
            '200 € über 12 Monate'
        ],
        [LanguageEnum.UK]: [
            'Чи можу я дозволити собі 1 000 000 €?',
            'Ціна 200?',
            'Коштує 200?',
            '200 € кожні 2 тижні',
            '200 € щокварталу',
            '€200 тис.',
            '200 гривень',
            '200 € щомісяця',
            '200 € щомісячних',
            'ПС5 за 200 €',
            'Накопичити 200 € до серпня',
            'Накопичити 200 € за 12 місяців',
            'Скільки місяців потрібно, щоб накопичити 200 €?',
            'Платити 200 € протягом 12 місяців'
        ],
        [LanguageEnum.FR]: [
            'Puis-je payer 1 000 000 € ?',
            'Payer 200 ?',
            'J’aimerais un PS5 à 200 €',
            '200 € toutes les 2 semaines',
            '200 € par an',
            '€200 millions',
            '200 dollars canadiens',
            '200 € par mois',
            'Épargner 200 € d’ici mai',
            'Épargner 200 € en 12 mois',
            'Combien de mois pour épargner 200 € ?',
            '200 € sur 12 mois'
        ],
        [LanguageEnum.ES]: [
            '¿Puedo pagar 1.000.000 €?',
            'Precio 200?',
            'Cuesta 200?',
            '200 € cada 2 semanas',
            '200 € trimestralmente',
            '€200 millones',
            '200 libras egipcias',
            '200 € al mes',
            'Ahorrar 200 € para el lunes',
            'Ahorrar 200 € en 12 meses',
            '¿Cuántos meses para ahorrar 200 €?',
            '200 € durante 12 meses'
        ]
    };
    const currencies = ['EUR', 'USD', 'GBP', 'CHF', 'UAH', 'CAD'];
    const examples = [
        ...Object.values(questions)
            .flat()
            .map(question => ({ question, baseCurrency: 'EUR', baseCurrencySymbol: '€' })),
        ...currencies.flatMap(baseCurrency =>
            Object.values(LanguageEnum).flatMap(language => {
                const formatter = new Intl.NumberFormat(language, {
                    style: 'currency',
                    currency: baseCurrency,
                    currencyDisplay: 'name',
                    maximumFractionDigits: 0
                });

                return [1, 2, 5].map(count => ({
                    question: formatter.format(count).replace(String(count), '200'),
                    baseCurrency,
                    baseCurrencySymbol: baseCurrency
                }));
            })
        ),
        { question: '200 dólares de Singapur', baseCurrency: 'USD', baseCurrencySymbol: '$' },
        { question: 'İ200?', baseCurrency: 'EUR', baseCurrencySymbol: 'İ' },
        { question: '-ẞ200?', baseCurrency: 'EUR', baseCurrencySymbol: 'ẞ' },
        { question: '200İ%', baseCurrency: 'EUR', baseCurrencySymbol: 'İ' },
        { question: '200ẞ%', baseCurrency: 'EUR', baseCurrencySymbol: 'ẞ' }
    ];
    const scenarios = examples.flatMap(({ question, baseCurrency, baseCurrencySymbol }) => {
        const amount = (question.includes('000') ? 1000000 : 200) + Number(question.endsWith('.50')) / 2;
        const ask = {
            question,
            baseCurrency,
            baseCurrencySymbol,
            currencyUnits: getFinanceCurrencyUnits(baseCurrency),
            clock: '2026-03-19'
        };

        return [
            { tool: FinanceChatToolEnum.MONEY_CHECK, input: { price: amount } },
            { tool: FinanceChatToolEnum.MONEY_CHECK, input: {} },
            { tool: FinanceChatToolEnum.SAVINGS_PLAN, input: { target: amount } },
            { tool: FinanceChatToolEnum.SAVINGS_PLAN, input: { target: amount, months: 12 } }
        ].map(request => ({ ...request, ...ask }));
    });
    const saving = {
        tool: FinanceChatToolEnum.SAVINGS_PLAN,
        baseCurrency: 'EUR',
        baseCurrencySymbol: '€',
        currencyUnits: getFinanceCurrencyUnits('EUR'),
        clock: '2026-03-19'
    };
    const cases = [
        ...scenarios,
        ...['\u2028', '\u2029', '\n', '\t', '\u202F'].map(separator => ({
            ...saving,
            tool: FinanceChatToolEnum.MONEY_CHECK,
            question: `Can I afford €10${separator}500 tickets?`,
            input: { price: 10500 }
        })),
        { ...saving, question: 'Save 100 € 12 months', input: { target: 100, months: 12 } },
        { ...saving, question: 'Save 100 € 50 monthly', input: { target: 100, monthly: 50 } }
    ];
    const output = spawnSync(binary, ['--scenario'], { input: [...cases.map(item => encode(item)), ''].join('\n'), encoding: 'utf8' });
    expect(output.status).toBe(0);
    const answers = output.stdout.trim().split('\n');
    expect(answers).toHaveLength(cases.length);

    return cases.flatMap((item, index) =>
        Number(hasSupportedFinanceScenario(item.tool, item.input, item)) === Number(answers[index]) ? [] : [index]
    );
};

const calls = (clock: Date, symbol: string, locale: LanguageEnum, random: (limit: number) => number) => {
    const call = (
        tool: string,
        input: unknown = {},
        question = 'Report my finances',
        insight: FinanceInsightRequestType | null = null
    ) => ({ tool, input, question, insight });
    const today = format(clock, 'yyyy-MM-dd');
    const price = random(900) + 1;
    const target = random(2000) + 100;
    const groups = ['CATEGORY', 'ACCOUNT', 'MERCHANT', 'TAG'];
    const filters = ['Restaurants & Cafes', 'Food', 'Travel', 'Work', 'Bank', 'Unknown', 'Market', 'Safe'];
    const periods = Object.values(FinancePeriodEnum).map(period =>
        period === FinancePeriodEnum.LAST_N_DAYS ? { period, days: 1 + random(366) } : period
    );
    const range = { from: format(addDays(clock, -random(120)), 'yyyy-MM-dd'), to: today };
    const months = 1 + random(23);
    const scenarios: Record<LanguageEnum, readonly string[]> = {
        [LanguageEnum.EN]: ['Can I afford', 'Save', 'in', 'months'],
        [LanguageEnum.FR]: ['Puis-je payer', 'Épargner', 'en', 'mois'],
        [LanguageEnum.UK]: ['Чи можу я дозволити собі', 'Накопичити', 'за', 'місяців'],
        [LanguageEnum.DE]: ['Kann ich mir das leisten', 'Sparen', 'in', 'Monaten'],
        [LanguageEnum.ES]: ['¿Puedo pagar', 'Ahorrar', 'en', 'meses']
    };
    const [buy, save, within, duration] = scenarios[locale];
    const other = Object.values(scenarios)[random(Object.values(scenarios).length)];

    return [
        ...Object.values(FinanceChatToolEnum).map(tool => call(tool)),
        ...groups.map(groupBy => call('SPENDING_SUMMARY', { groupBy, period: 'THIS_YEAR' })),
        ...['Joint', 'Closed', 'Guest', 'Lending', 'Borrowing', 'Archived tag', 'Linked', 'Removed', 'fares'].map(filter =>
            call('SPENDING_SUMMARY', { filter })
        ),
        ...filters.map(filter => call('SPENDING_SUMMARY', { filter })),
        ...periods.map(period => call('SPENDING_SUMMARY', { period, groupBy: groups[random(4)] })),
        ...['fun food', 'sky art', 'tea day', 'hiddenalias', '𐐨𐐩𐐪𐐬'].map(filter => call('SPENDING_SUMMARY', { filter })),
        call('FIND_TRANSACTIONS', { query: 'түркістан' }),
        ...['Festival', 'Future', 'Ended', 'ամառ'].map(budget => call('BUDGET_STATUS', { budget })),
        ...[1, 8].map(limit => call('FIND_TRANSACTIONS', { period: range, query: 'demo', limit })),
        call('FIND_TRANSACTIONS', { query: 'MiXeD', period: range }),
        call('SPENDING_SUMMARY', { period: range, filter: 'MiXeD Markt 🛒' }),
        call('SPENDING_SUMMARY', { period: range, groupBy: 'TAG', kind: 'INCOME' }),
        call('SPENDING_SUMMARY', { period: range, filter: 'Groceries and meals' }),
        ...['αθήνα șț ẃ', 'écor', 'Straße', 'L’Atelier', 'żółć šž', 'түркістан', 'nước', 'shop ꙁ'].map(filter =>
            call('SPENDING_SUMMARY', { groupBy: 'MERCHANT', filter })
        ),
        call('SPENDING_SUMMARY', { period: range, filter: 'Food' }),
        call('COMPARE_PERIODS', { period: range, previousPeriod: periods[random(periods.length)] }),
        call('SPENDING_SUMMARY', { period: { from: today, to: format(addDays(clock, 1), 'yyyy-MM-dd') } }),
        call('MONEY_CHECK', { price }, `${other[0]} ${symbol}${price + 1}?`),
        call('MONEY_CHECK', { price }, `${buy} ${symbol}${price}?`),
        call('SAVINGS_PLAN', { target, months }, `${save} ${symbol}${target} ${within} ${months} ${duration}`),
        ...Array.from({ length: 4 }, () =>
            call('SPENDING_SUMMARY', {
                period: random(2) ? periods[random(periods.length)] : range,
                filter: filters[random(filters.length)],
                groupBy: groups[random(groups.length)],
                kind: random(2) ? 'EXPENSE' : 'INCOME'
            })
        ),
        call('FIND_TRANSACTIONS', { largest: true }),
        call('FIND_TRANSACTIONS', { query: 'demo', limit: 1 + random(8) }),
        call('SPENDING_SUMMARY', { filter: 'Fund', kind: 'INCOME' }),
        call('SPENDING_SUMMARY', { filter: 'Loan', kind: 'INCOME' }),
        call('SPENDING_SUMMARY', { filter: 'Instalments' }),
        call('FIND_TRANSACTIONS', { query: 'Pending' }),
        call('FIND_TRANSACTIONS', { query: 'Shop' }),
        call('SPENDING_SUMMARY', { filter: 'Coffee 東京' }),
        call('FIND_TRANSACTIONS', { query: 'MiXeD' }),
        call('BUDGET_STATUS', { budget: 'Plan' }),
        call('BUDGET_STATUS', { budget: 'Food' }),
        call('SPENDING_TREND', { filter: 'Food' }),
        call('COMPARE_PERIODS', { filter: 'Food' }),
        call('MONEY_CHECK', { price }, `Can I afford ${symbol}${price}?`),
        call('MONEY_CHECK', { price }, 'Can I afford 2?'),
        call('SAVINGS_PLAN', { target, months: 7 }, `Save ${symbol}${target} in 7 months`),
        call('SAVINGS_PLAN', { target }, `Save ${symbol}${target}`),
        call('SPENDING_SUMMARY', { period: 'INVALID' }),
        call('FIND_TRANSACTIONS', { largest: true, query: 'demo' }),
        call('UNKNOWN'),
        call('SPENDING_TREND', {}, 'History', { kind: FinanceInsightKindEnum.HISTORY, today }),
        call('SPENDING_SUMMARY', { filter: 'Food' }, 'Cut', { kind: FinanceInsightKindEnum.CUT, today, percent: 25 }),
        ...['restaurant', 'ресторанах', 'restaurante', `Kids  <&>\u200B care\u0007${' 🧸'.repeat(40)}`].map(filter =>
            call('SPENDING_SUMMARY', { period: 'THIS_MONTH', filter }, 'Cut', { kind: FinanceInsightKindEnum.CUT, today, percent: 50 })
        ),
        ...([FinanceInsightKindEnum.CHANGE, FinanceInsightKindEnum.NOTABLE] as const).map(kind =>
            call('COMPARE_PERIODS', {}, 'Compare', { kind, today })
        )
    ];
};

const checkSnapshot = (seed: number, clock: Date, household: FinanceHousehold) => {
    if (seed === 6) {
        expect(household.accounts.find(account => account.name === 'Removed')?.ledgerOnly).toBe(true);
        expect(
            household.budgets.find(plan => plan.projection.main)?.projection.entries.some(entry => entry.source === 'INSTALLMENT:10')
        ).toBe(true);
        expect(household.transactions.find(item => item.id === '82')?.transferAccounts).toContain('a10');
        expect(household.transactions.find(item => item.id === '58')?.transferAccounts).toContain('a10');
    }
    if (seed === 215) {
        expect(household.accounts.find(account => account.key === 'a1')?.balance_micro).toBe(90123456);
        expect(household.accounts.find(account => account.key === 'a8')?.ledgerOnly).toBe(true);
        expect(household.recurring.some(item => item.name === 'Club' && item.active)).toBe(true);
        expect(household.recurring.some(item => item.name === 'Deleted')).toBe(false);
    }
    if (seed === 270) {
        expect(household.runwayMonths).toContain(format(new Date(clock.getFullYear(), clock.getMonth() - 10, 5), 'yyyy-MM'));
        expect(household.accounts.find(account => account.name === 'Joint')?.owned).toBe(true);
    }
    if (seed !== 0) {
        expect({ seed, detected: household.recurring.some(item => item.name === 'STREAMBOX') }).toEqual({ seed, detected: true });
    }
    if (seed === 143 || seed === 3) {
        const plan = household.budgets.find(item => item.projection.main);
        expect(plan?.projection.limits).toEqual([]);
        expect(plan?.projection.otherLimit).toBe(convertToMicroUnits(seed === 143 ? 30 : -50));
    }
    if (seed === 143) {
        expect(household.currency).toBe('VND');
        expect(household.accounts.find(account => account.currency === 'BTC')?.balanceRate).toBe(2500000000);
    }
    if (seed === 4) {
        expect(household.categories.some(item => item.searchable && item.titleEn === 'Restaurants & Cafes')).toBe(true);
        const plan = household.budgets.find(item => item.projection.main);
        expect(plan?.projection.otherLimit).toBe(convertToMicroUnits(130));
        expect(plan?.projection.reservations.length).toBeGreaterThan(0);
        expect(plan?.projection.from).toBe('2024-03-12');
        expect(household.accounts.find(item => item.name === 'Safe')?.balanceRate).toBe(0.93711);
    }
};

const batch = Effect.fnUntraced(function* (seed: number) {
    let state = seed;
    const random = (limit: number) => {
        state = (state * 1664525 + 1013904223) % 4294967296;

        return Math.floor((state / 4294967296) * limit);
    };
    const dates = [
        '2025-02-28',
        '2024-02-29',
        '2025-01-01',
        '2024-12-31',
        '2024-03-31',
        '2024-04-01',
        '2024-03-10',
        '2024-11-03',
        '2025-06-30'
    ];
    const date = dates.at(seed);
    const minutes = random(60);
    const seconds = random(60);
    const clock = isDefined(date) ? new Date(`${date}T00:00:00`) : addDays(new Date(2024, 0, 1), random(731));
    clock.setHours((seed * 7) % 24, minutes, seconds);
    if (seed === 5) {
        const originalFormatter = Intl.NumberFormat;
        yield* Effect.addFinalizer(() =>
            Effect.sync(() => {
                Intl.NumberFormat = originalFormatter;
            })
        );
        Intl.NumberFormat = new Proxy(originalFormatter, {
            construct(target, [locales, options]: ConstructorParameters<typeof Intl.NumberFormat>) {
                return new target(locales, { ...options, roundingMode: 'halfEven' });
            }
        });
    }
    const original = Reflect.get(DatabaseSync.prototype, 'prepare');
    yield* Effect.addFinalizer(() =>
        Effect.sync(() => {
            DatabaseSync.prototype.prepare = original;
        })
    );
    DatabaseSync.prototype.prepare = function prepare(query) {
        return original.call(this, query.replaceAll("'now'", `'${clock.toISOString()}'`));
    };
    const today = format(clock, 'yyyy-MM-dd');

    yield* TestClock.setTime(clock.getTime());
    const [sqlite] = yield* Db.unsafeRead<{ readonly day: string }>("SELECT date('now','localtime') AS day");
    expect(sqlite.day).toBe(today);
    const households = yield* FinanceHouseholdService;
    if (seed === 0) {
        const before = yield* Db.totalChanges;
        const primaryOnly = new Proxy(yield* Db, {
            get: (database, key): unknown => (key === '$replicas' ? [] : Reflect.get(database, key))
        });
        expect(yield* Db.readTransaction(Db.totalChanges).pipe(Effect.provideService(Db, primaryOnly))).toBe(before);
        expect(yield* households.snapshot(clock, null)).toBeNull();
        expect(yield* Db.totalChanges).toBe(before);
    }
    yield* seedFinanceHousehold(seed, clock, random);
    const before = yield* Db.totalChanges;
    const household = yield* households.snapshot(clock, null).pipe(Effect.map(Option.fromNullOr), Effect.map(Option.getOrThrow));
    expect(yield* Db.totalChanges).toBe(before);
    if (seed === 1) {
        const plan = household.budgets.find(item => item.projection.main);
        expect(plan?.projection.limits.find(item => item.category === 'c302')?.amount).toBe(convertToMicroUnits(-10));
        expect(household.accounts.find(account => account.name === 'Loan')?.convertedOutstanding).toBeCloseTo(281142371.1);
        const refresh = yield* RecurringRefreshService;
        yield* Effect.all([refresh.refresh(clock), households.snapshot(clock, null)], { concurrency: 'unbounded' });
    }
    checkSnapshot(seed, clock, household);
    const tools = yield* FinanceToolset;
    const definitions = new Map<string, (typeof tools)[number]>(tools.map(item => [item.name, item]));

    return yield* Effect.forEach(
        calls(clock, household.symbol, household.locale, random),
        Effect.fnUntraced(function* ({ tool, input, question, insight }) {
            const definition = definitions.get(tool);
            const args = isDefined(definition) ? normalizeFinanceToolArguments(definition.name, input) : input;
            const context = {
                tool,
                clock,
                question,
                insight,
                language: null,
                baseCurrency: household.currency,
                baseCurrencySymbol: household.symbol,
                direct: isDefined(insight),
                input: { arguments: args }
            };
            const run = Effect.gen(function* () {
                if (!isDefined(definition)) {
                    return FinanceToolRejectionEnum.UNKNOWN_TOOL;
                }
                if (!context.direct && !hasSupportedFinanceScenario(definition.name, args, context)) {
                    return FinanceToolRejectionEnum.UNSUPPORTED_SCENARIO;
                }

                return yield* definition.run(args).pipe(
                    Effect.provideService(FinanceInsightRequest, insight),
                    Effect.catchTag('SchemaError', () => Effect.succeed(FinanceToolRejectionEnum.INVALID_ARGUMENTS))
                );
            });
            const comparison = prepareFinanceComparison({ ...context, result: yield* run }, household);

            return { seed, ...comparison };
        })
    );
});

const measure = Effect.fnUntraced(function* (binary: string) {
    const clock = new Date(2026, 2, 19, 21);
    const households = yield* FinanceHouseholdService;

    const refresh = yield* RecurringRefreshService;
    yield* refresh.detect(clock);
    yield* Db.unsafeRead("INSERT INTO accounts(id,title,title_search,type,nature,instrument_id) VALUES(1,'Bank','bank','BANK','ASSET',1)");
    yield* Db.unsafeRead(`WITH RECURSIVE ids(id) AS (SELECT 1 UNION ALL SELECT id+1 FROM ids WHERE id<20000)
        INSERT INTO transactions(id,type,title,operated_at,from_account_id,exchange_rate) SELECT id,'EXPENSE','Market ' || id,1773500000-id,1,1 FROM ids`);
    yield* Db.unsafeRead(
        "INSERT INTO transaction_entries(type,account_id,transaction_id,amount) SELECT 'CREDIT',1,id,3425000 FROM transactions"
    );
    const [elapsed, household] = yield* Effect.timed(
        households.snapshot(clock, null).pipe(Effect.map(Option.fromNullOr), Effect.map(Option.getOrThrow))
    );
    expect(household.transactions).toHaveLength(20000);
    const [engineTime, response] = yield* Effect.timed(
        Effect.sync(() =>
            spawnSync(binary, ['--batch'], {
                input: `${encode({
                    household,
                    action: { tool: 'SPENDING_SUMMARY', arguments: { period: 'THIS_MONTH', groupBy: 'MERCHANT' } },
                    context: { clock: '2026-03-19', question: 'Report', baseCurrency: household.currency }
                })}\n`,
                encoding: 'utf8',
                maxBuffer: 16777216
            })
        )
    );
    expect({ status: response.status, errors: response.stderr }).toEqual({ status: 0, errors: '' });
    expect((yield* decode(response.stdout))['rows']).toHaveLength(20000);
    process.stdout.write(
        `20,000 unique merchants, snapshot ${Duration.toMillis(elapsed)} ms, engine ${Duration.toMillis(engineTime)} ms\n`
    );
});

const decode = Schema.decodeUnknownEffect(Schema.fromJsonString(Schema.JsonObject));
const encode = Schema.encodeSync(Schema.fromJsonString(Schema.Unknown));
const extraSeeds = (process.env['BUDGIE_FINANCE_SEEDS'] ?? '').split(',').filter(isNotEmptyString).map(Number);

it.effect(
    'matches native finance facts on seeded migrated households',
    () =>
        Effect.gen(function* () {
            const benchmark = yield* Config.Int('BUDGIE_FINANCE_BENCH').pipe(Config.withDefault(0));
            const { binary, exit } = yield* compile(benchmark === 1);
            const seeds = [0, 1, 2, 3, 4, 5, 6, 7, 105, 143, 215, 270, ...extraSeeds];
            const batches = yield* Effect.forEach(seeds, seed =>
                batch(seed).pipe(
                    Effect.scoped,
                    Effect.provide([
                        toolsLayer,
                        TestDbLayer,
                        FinanceHouseholdService.layer,
                        RecurringRefreshService.layer,
                        TestClock.layer()
                    ])
                )
            );
            expect(yield* exit).toBe(0);

            if (benchmark === 1) {
                yield* measure(binary).pipe(
                    Effect.provide([TestDbLayer, FinanceHouseholdService.layer, RecurringRefreshService.layer]),
                    TestClock.withLive
                );
            }
            const cases = batches.flat();
            for (const seed of [1, 3, 143]) {
                const budget = cases.find(item => item.seed === seed && item.request.action.tool === 'BUDGET_STATUS');
                expect(budget?.expected).toHaveProperty('visual');
            }
            const successes = cases.filter(item => !('rejection' in item.expected));
            expect(new Set(successes.map(item => item.request.action.tool)).size).toBe(Object.values(FinanceChatToolEnum).length);
            expect(
                new Set(successes.filter(item => 'insightScope' in item.expected).map(item => item.request.context.insight?.kind)).size
            ).toBe(Object.values(FinanceInsightKindEnum).length);
            const response = spawnSync(binary, ['--batch'], {
                input: `${cases.map(item => encode(item.request)).join('\n')}\n`,
                encoding: 'utf8',
                maxBuffer: 16777216
            });
            expect({ status: response.status, errors: response.stderr }).toEqual({ status: 0, errors: '' });
            const lines = response.stdout.trim().split('\n');

            expect(lines).toHaveLength(cases.length);
            const failures: string[] = [];
            for (const [index, { seed, expected, request }] of cases.entries()) {
                const actual = yield* decode(lines[index]);
                const differences = compareFinanceFacts(expected, actual, request.household);

                if (differences.length > 0) {
                    failures.push(encode({ seed, index, tool: request.action.tool, insight: request.context.insight?.kind, differences }));
                }
            }
            expect({ failures, scenarios: checkScenarios(binary) }).toEqual({ failures: [], scenarios: [] });
        }).pipe(Effect.scoped),
    180000 + extraSeeds.length * 3000
);
