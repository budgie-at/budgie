import { BudgetRepository, getInclusiveEnd } from '@budgie/budget';
import {
    AccountEntityTable,
    BudgetKindEnum,
    CategoryEntityTable,
    CategoryRepository,
    Db,
    DebtEventEntityTable,
    DEFAULT_TRANSACTION_FILTER,
    RUNWAY_WINDOW_MONTHS,
    StatisticsRepository,
    DefaultCategoryTranslationEntityTable,
    InstrumentEntityTable,
    InstrumentRepository,
    InstrumentTypeEnum,
    RecurringSeriesKindEnum,
    SettingsRepository,
    TagEntityTable,
    TransactionConsolidationTypeEnum,
    TransactionEntityTable,
    TransactionEntryEntityTable,
    TransactionEntryTypeEnum,
    TransactionTagsEntityTable,
    TransactionTypeEnum,
    buildCategoryTranslationJoinCondition,
    buildConversionRateSql,
    buildSpendingEntryCondition,
    buildSelectableCategoryCondition,
    isOwnRow,
    getExchangeRateWithHistoricalFallbackSql,
    PERSONAL_SYNC_ZONE,
    transactionFilters
} from '@budgie/contracts';
import { RecurringRefreshService, RecurringService } from '@budgie/recurring';
import { addDays } from 'date-fns/addDays';
import { eachMonthOfInterval } from 'date-fns/eachMonthOfInterval';
import { format } from 'date-fns/format';
import { and, eq, inArray, isNotNull, isNull, ne, or, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/sqlite-core';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { isDefined, isNotEmptyArray, isPositiveNumber } from '@rnw-community/shared';

import { groupBy } from '../../@generic/utils/group-by.util';
import { BudgetProjectionService } from '../../budget/service/budget-projection.service';
import { BalanceQueryService } from '../../finance-query/service/balance-query.service';
import { DEFAULT_DECIMAL_PLACES } from '../../i18n/constant/default-decimal-places.constant';
import { DEFAULT_INSTRUMENT } from '../../settings/constants/default-instrument.constant';

import type { BudgetCommittedSourceInterface } from '@budgie/budget';
import type { LanguageEnum } from '@budgie/contracts';

export class FinanceHouseholdService extends Context.Service<FinanceHouseholdService>()('@budgie/app/FinanceHouseholdService', {
    make: Effect.gen(function* () {
        const settingsRepository = yield* SettingsRepository;
        const instrumentRepository = yield* InstrumentRepository;
        const balances = yield* BalanceQueryService;
        const categoryRepository = yield* CategoryRepository;
        const statistics = yield* StatisticsRepository;
        const budgets = yield* BudgetRepository;
        const projections = yield* BudgetProjectionService;
        const recurring = yield* RecurringService;
        const refresh = yield* RecurringRefreshService;
        const day = (date: Date) => format(date, 'yyyy-MM-dd');
        const category = (id: number | null) => (isDefined(id) ? `c${id}` : '');
        const source = (value: BudgetCommittedSourceInterface | null) => (isDefined(value) ? `${value.kind}:${value.id}` : '');
        const units = new Set([InstrumentTypeEnum.CRYPTO, InstrumentTypeEnum.EQUITY, InstrumentTypeEnum.ETF, InstrumentTypeEnum.FUND]);
        const currency = alias(InstrumentEntityTable, 'finance_currency');
        const currencyId = sql.raw('finance_currency.id');
        const original = alias(TransactionEntityTable, 'finance_original');
        const entry = TransactionEntryEntityTable;
        const transaction = TransactionEntityTable;

        const readTransactions = Effect.fnUntraced(function* (baseId: number) {
            const links = yield* Db.query(db =>
                db
                    .select({ id: TransactionTagsEntityTable.transactionId, tag: TransactionTagsEntityTable.tagId })
                    .from(TransactionTagsEntityTable)
            );
            const tags = groupBy(links, link => link.id);
            const additionalAccounts = yield* Db.query(db =>
                db
                    .selectDistinct({ id: entry.transactionId, account: entry.accountId })
                    .from(entry)
                    .innerJoin(transaction, eq(transaction.id, entry.transactionId))
                    .where(
                        and(
                            transactionFilters.buildLedgerEntryCondition(),
                            sql`${entry.accountId} IS NOT ${transaction.fromAccountId} AND ${entry.accountId} IS NOT ${transaction.toAccountId}`
                        )
                    )
            );
            const entryAccounts = groupBy(additionalAccounts, item => item.id);
            const rows = yield* Db.query(db =>
                db
                    .select({
                        id: transaction.id,
                        title: transaction.title,
                        comment: transaction.comment,
                        date: transaction.operatedAt,
                        kind: transaction.type,
                        fromAccount: transaction.fromAccountId,
                        toAccount: transaction.toAccountId,
                        fundAccount: transaction.fundAccountId,
                        debtAccount: DebtEventEntityTable.debtAccountId,
                        account: entry.accountId,
                        category: entry.categoryId,
                        amount: entry.amount,
                        original: entry.originalTransactionId,
                        refundDate: original.operatedAt,
                        type: entry.type,
                        baseId: entry.baseInstrumentId,
                        base: entry.baseAmount,
                        rate: entry.baseExchangeRate
                    })
                    .from(transaction)
                    .innerJoin(entry, eq(entry.transactionId, transaction.id))
                    .innerJoin(AccountEntityTable, eq(entry.accountId, AccountEntityTable.id))
                    .leftJoin(
                        DebtEventEntityTable,
                        and(eq(DebtEventEntityTable.transactionId, transaction.id), isNull(DebtEventEntityTable.deletedAt))
                    )
                    .leftJoin(original, eq(original.id, entry.originalTransactionId))
                    .where(
                        and(
                            transactionFilters.buildVisibleTransactionCondition(),
                            transactionFilters.buildNonDebtAccountCondition(),
                            ne(transaction.type, TransactionTypeEnum.ADJUSTMENT),
                            or(
                                and(
                                    transactionFilters.buildPrimaryLedgerEntryCondition(),
                                    buildSpendingEntryCondition(),
                                    or(
                                        transactionFilters.buildExpenseAnalyticsEntryCondition(),
                                        eq(transaction.type, TransactionTypeEnum.INCOME)
                                    )
                                ),
                                and(
                                    eq(transaction.consolidationType, TransactionConsolidationTypeEnum.REFUND),
                                    isNotNull(entry.originalTransactionId),
                                    isNull(entry.deletedAt),
                                    eq(entry.type, TransactionEntryTypeEnum.DEBIT)
                                )
                            )
                        )
                    )
                    .orderBy(transaction.id, entry.id)
            );
            const split = (row: (typeof rows)[number]) => ({
                category: category(row.category),
                amount_micro: row.amount,
                ...(isDefined(row.original) && { account: `a${row.account}` }),
                ...(isDefined(row.refundDate) && { day: day(row.refundDate) }),
                ...(row.baseId === baseId && { base: row.base, rate: row.rate })
            });

            return [
                ...groupBy(rows, row => (row.type === TransactionEntryTypeEnum.FEE ? `fee:${row.id}:${row.account}` : row.id)).values()
            ].flatMap(group => {
                const primary = group.filter(row => !isDefined(row.original));
                const [first] = primary;
                if (!isDefined(first)) {
                    return [];
                }
                const linked = [
                    first.fromAccount,
                    first.toAccount,
                    first.fundAccount,
                    first.debtAccount,
                    ...(entryAccounts.get(first.id) ?? []).map(item => item.account)
                ].filter(id => isDefined(id) && id !== first.account);

                return {
                    id: String(first.id),
                    date: day(first.date),
                    time: first.date.getTime(),
                    kind: first.type === TransactionEntryTypeEnum.FEE ? TransactionTypeEnum.EXPENSE : first.kind,
                    ...(first.type === TransactionEntryTypeEnum.FEE && { fee: true, parentKind: first.kind }),
                    ...(isNotEmptyArray(linked) && { transferAccounts: [...new Set(linked)].map(id => `a${id}`) }),
                    account: `a${first.account}`,
                    title: first.title,
                    comment: first.comment,
                    tags: tags.get(first.id)?.map(link => `t${link.tag}`) ?? [],
                    splits: primary.map(split),
                    refunds: group.filter(row => isDefined(row.original)).map(split)
                };
            });
        });

        const readBudgets = Effect.fnUntraced(function* (clock: Date, baseId: number) {
            const main = yield* budgets.findMain;
            const plans = yield* budgets.findAllMain;
            const events = yield* budgets.findActiveEvents(clock);
            const active = [...plans, ...events.filter(event => !isDefined(event.startsAt) || event.startsAt <= clock)];

            return yield* Effect.forEach(
                active.filter(plan => isPositiveNumber(plan.instrumentId)),
                Effect.fnUntraced(function* (plan) {
                    const { input, hasIncomeRates, unvaluedCategoryIds } = yield* projections.loadInputs(plan, clock);
                    const instrument = yield* instrumentRepository.findById(plan.instrumentId);
                    const from = day(input.periodStart);
                    const to = day(getInclusiveEnd(input.nextPeriodStart));

                    return {
                        name: plan.name,
                        ...(plan.kind === BudgetKindEnum.EVENT && { start: from, end: to }),
                        projection: {
                            from,
                            to,
                            main: main?.id === plan.id,
                            base: baseId === plan.instrumentId,
                            symbol: instrument?.symbol ?? DEFAULT_INSTRUMENT.symbol,
                            hasIncomeRates,
                            missing: unvaluedCategoryIds.map(category),
                            overallLimit: input.overallLimit,
                            hasOtherLimit: isPositiveNumber(plan.otherLimit),
                            otherLimit: input.otherLimit,
                            limits: input.categoryLimits.map(limit => ({
                                category: category(limit.categoryId),
                                amount: limit.limitAmount
                            })),
                            entries: input.entries.map(item => ({
                                category: category(item.categoryId),
                                amount: item.amount,
                                day: day(item.operatedAt),
                                source: source(item.committedSource)
                            })),
                            charges: input.upcomingCharges.map(item => ({
                                category: category(item.categoryId),
                                amount: item.amount,
                                day: day(item.date),
                                source: source(item.source),
                                cadence: item.cadenceDays,
                                valued: item.hasRate !== false
                            })),
                            reservations: input.reservations.map(item => ({ category: category(item.categoryId), amount: item.amount }))
                        }
                    };
                })
            );
        });

        const readRecurring = Effect.fnUntraced(function* (clock: Date) {
            const series = yield* recurring.listSeries(clock);
            const months = eachMonthOfInterval({ start: clock, end: addDays(clock, 14) });
            const calendars = yield* Effect.forEach(months, month => recurring.calendar(month.getFullYear(), month.getMonth(), clock));

            return {
                recurring: series
                    .filter(item => item.kind === RecurringSeriesKindEnum.EXPENSE)
                    .map(item => ({
                        name: item.title,
                        active: item.isActive,
                        amount_micro: item.amount,
                        valued: item.hasRate,
                        cadence: item.cadenceUnit,
                        interval: item.cadenceInterval
                    })),
                forecast: calendars.flatMap((calendar, index) =>
                    [...calendar.forecastedEntriesByDay.values()].flat().map(item => ({
                        date: day(new Date(months[index].getFullYear(), months[index].getMonth(), item.dayOfMonth)),
                        name: item.title,
                        amount: item.latestAmount,
                        valued: item.hasRate
                    }))
                )
            };
        });

        const read = Effect.fnUntraced(function* (clock: Date, language: LanguageEnum | null) {
            const settings = yield* settingsRepository.getSettings();
            const base =
                (yield* instrumentRepository.findById(settings.defaultInstrumentId ?? DEFAULT_INSTRUMENT.id)) ?? DEFAULT_INSTRUMENT;
            const locale = language ?? settings.language;
            const visible = yield* balances.accounts(base.id);
            const runway = yield* statistics.getFinanceRunwaySeriesQuery(
                DEFAULT_TRANSACTION_FILTER,
                base.id,
                RUNWAY_WINDOW_MONTHS,
                settings.isRunwayCryptoIncluded
            );
            const catalog = yield* Db.query(db =>
                db
                    .select({
                        id: AccountEntityTable.id,
                        title: AccountEntityTable.title,
                        type: AccountEntityTable.type,
                        debtType: AccountEntityTable.debtType,
                        isActive: AccountEntityTable.isActive,
                        deletedAt: AccountEntityTable.deletedAt,
                        searchable:
                            sql<boolean>`${and(isOwnRow(AccountEntityTable), isNull(AccountEntityTable.parentId), isNull(AccountEntityTable.deletedAt))}`.mapWith(
                                Boolean
                            ),
                        instrument: { id: currency.id, type: currency.type, code: currency.code, symbol: currency.symbol }
                    })
                    .from(AccountEntityTable)
                    .innerJoin(currency, eq(currency.id, AccountEntityTable.instrumentId))
            );
            const visibleIds = new Set(visible.map(account => account.id));
            const searchableAccounts = new Set(catalog.filter(account => account.searchable).map(account => account.id));
            const accounts = [
                ...visible,
                ...catalog
                    .filter(account => !visibleIds.has(account.id))
                    .map(account => ({
                        ...account,
                        balance: 0,
                        isActive: account.isActive && !isDefined(account.deletedAt),
                        includeInNetWorth: false,
                        isSharedByOther: true,
                        debtOutstanding: null
                    }))
            ];
            const searchable = yield* categoryRepository.findBySearchQuery('', true, locale);
            const otherCategories = yield* Db.query(db =>
                db
                    .select({
                        id: CategoryEntityTable.id,
                        titleEn: CategoryEntityTable.titleEn,
                        titleTags: CategoryEntityTable.titleTags,
                        title: sql<string>`COALESCE(${DefaultCategoryTranslationEntityTable.title}, ${CategoryEntityTable.title})`
                    })
                    .from(CategoryEntityTable)
                    .leftJoin(DefaultCategoryTranslationEntityTable, buildCategoryTranslationJoinCondition(locale))
                    .where(sql`(${buildSelectableCategoryCondition(PERSONAL_SYNC_ZONE)}) IS NOT TRUE`)
            );
            const tags = yield* Db.query(db =>
                db
                    .select({
                        id: TagEntityTable.id,
                        name: TagEntityTable.title,
                        titleTags: TagEntityTable.titleTags,
                        titleEn: TagEntityTable.titleEn,
                        searchable: isOwnRow(TagEntityTable).mapWith(Boolean)
                    })
                    .from(TagEntityTable)
            );
            const rates = yield* Db.query(db =>
                db
                    .select({
                        id: currency.id,
                        rate: getExchangeRateWithHistoricalFallbackSql(base.id, currencyId),
                        ledger: buildConversionRateSql(base.id, currencyId)
                    })
                    .from(currency)
                    .where(
                        inArray(
                            currency.id,
                            accounts.map(account => account.instrument.id)
                        )
                    )
            );
            const ratesById = new Map(rates.map(row => [row.id, row]));
            const evenCentTie = 1.125;
            const formatter = new Intl.NumberFormat('en-US', {
                minimumFractionDigits: DEFAULT_DECIMAL_PLACES,
                maximumFractionDigits: DEFAULT_DECIMAL_PLACES
            });

            return {
                currency: base.code,
                symbol: base.symbol,
                locale,
                showCents: settings.showCents,
                roundHalfEven: formatter.format(evenCentTie) === '1.12',
                runwayCrypto: settings.isRunwayCryptoIncluded,
                runwayMonths: runway.map(row => row.month),

                categories: [...searchable, ...otherCategories].map((row, index) => ({
                    key: category(row.id),
                    name: row.title,
                    titleEn: row.titleEn,
                    ...(isDefined(row.titleTags) && { titleTags: row.titleTags }),
                    searchable: index < searchable.length
                })),
                tags: tags.map(tag => ({
                    key: `t${tag.id}`,
                    name: tag.name,
                    ...(isDefined(tag.titleTags) && { titleTags: tag.titleTags }),
                    ...(isDefined(tag.titleEn) && { titleEn: tag.titleEn }),
                    searchable: tag.searchable
                })),
                accounts: accounts.map(account => ({
                    key: `a${account.id}`,
                    name: account.title,
                    type: account.type,
                    currency: account.instrument.code,
                    symbol: account.instrument.symbol,
                    ...(account.instrument.id !== base.id && {
                        balanceRate: ratesById.get(account.instrument.id)?.rate ?? null,
                        ledgerRate: ratesById.get(account.instrument.id)?.ledger ?? null
                    }),
                    ...(!visibleIds.has(account.id) && { ledgerOnly: true }),
                    balance_micro: account.balance,
                    active: account.isActive,
                    owned: !account.isSharedByOther,
                    searchable: searchableAccounts.has(account.id),
                    in_net_worth: account.includeInNetWorth,
                    debt_type: account.debtType,
                    ...(units.has(account.instrument.type) && { unit: account.instrument.symbol }),
                    ...(isDefined(account.debtOutstanding) && {
                        outstanding: account.debtOutstanding.amount,
                        convertedOutstanding: account.debtOutstanding.convertedAmount
                    })
                })),
                transactions: yield* readTransactions(base.id),
                budgets: yield* readBudgets(clock, base.id),
                ...(yield* readRecurring(clock))
            };
        });

        return {
            snapshot: Effect.fn('FinanceHouseholdService.snapshot')(function* (clock: Date, language: LanguageEnum | null) {
                if (!(yield* refresh.initialized)) {
                    return null;
                }

                return yield* Db.readTransaction(read(clock, language));
            })
        };
    })
}) {
    static readonly layer = Layer.effect(FinanceHouseholdService, FinanceHouseholdService.make).pipe(
        Layer.provide([
            SettingsRepository.layer,
            InstrumentRepository.layer,
            BalanceQueryService.layer,
            CategoryRepository.layer,
            StatisticsRepository.layer,
            BudgetRepository.layer,
            BudgetProjectionService.layer,
            RecurringRefreshService.layer,
            RecurringService.layer
        ])
    );
}
