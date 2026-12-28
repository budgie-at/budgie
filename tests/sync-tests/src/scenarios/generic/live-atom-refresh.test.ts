import { accountBalanceAtom } from '@app/account/query/use-account-balance.query';
import { archivedAccountBalanceAtom } from '@app/account/query/use-archived-account-balance.query';
import { archivedAccountsAtom } from '@app/account/query/use-archived-accounts.query';
import { debtAccountManualSettledAmountAtom } from '@app/account/query/use-debt-account-manual-settled-amount.query';
import { debtAccountProgressAtom } from '@app/account/query/use-debt-account-progress-summary.query';
import { accountByIdAtom } from '@app/account/query/use-get-account-by-id.query';
import { accountsByIntegrationIdAtom } from '@app/account/query/use-get-accounts-by-integration-id.query';
import { homeAccountRowsAtom } from '@app/account/query/use-home-page-data.query';
import { inactiveAccountsAtom } from '@app/account/query/use-inactive-accounts.query';
import { netWorthAtom } from '@app/account/query/use-net-worth.query';
import { accountCountAtom, searchAccountsAtom } from '@app/account/query/use-search-accounts-grouped.query';
import { searchAccountsSortedAtom } from '@app/account/query/use-search-accounts-sorted.query';
import { unitInstrumentBalanceAtom } from '@app/account/query/use-unit-instrument-balance.query';
import { genericBudgetTemplateAtom, suggestedBudgetTemplateAtom } from '@app/budget/hooks/use-budget-template-draft.hook';
import { activeBudgetWidgetAtom } from '@app/budget/query/use-get-active-budget-widget.query';
import { activeBudgetAtom } from '@app/budget/query/use-get-active-budget.query';
import { budgetCategoryLimitsAtom } from '@app/budget/query/use-get-budget-category-limits.query';
import { budgetProjectionAtom } from '@app/budget/query/use-get-budget-projection.query';
import { budgetSpentAtom } from '@app/budget/query/use-get-budget-spent.query';
import {
    atmCashWithdrawalTransactionIdsAtom,
    categorizeInboxClustersAtom,
    categoryEvidenceAtom,
    tagEvidenceAtom,
    uncategorizedRowsAtom,
    untaggedRowsAtom
} from '@app/categorize-inbox/constant/categorize-inbox-atoms.constant';
import { categoryUsageAtom } from '@app/category/query/use-categories-with-usage.query';
import { categoryByIdAtom } from '@app/category/query/use-get-category-by-id.query';
import { nonSystemCategoriesAtom } from '@app/category/query/use-non-system-categories.query';
import { searchCategoriesAtom } from '@app/category/query/use-search-categories.query';
import { exchangeRatesUpdatedAtAtom } from '@app/exchange-rate/query/use-exchange-rates-updated-at.query';
import { rateByBaseAndQuoteIdsAtom } from '@app/exchange-rate/query/use-get-rates-by-base-and-quote-ids.query';
import { installmentPlanScheduleAtom } from '@app/installment-plan/query/use-installment-plan-schedule.query';
import { instrumentByIdAtom } from '@app/instrument/query/use-get-instrument-by-id.query';
import { instrumentsByTypeAtom } from '@app/instrument/query/use-get-instruments-by-type.query';
import { latestMarketDataJobAtom, marketPriceCountAtom } from '@app/market-data/query/use-instrument-market-data-progress.query';
import { recentMarketPricesAtom } from '@app/market-data/query/use-instrument-market-data.query';
import { instrumentPositionEntriesAtom } from '@app/market-data/query/use-instrument-positions.query';
import { allMccCategoriesAtom } from '@app/mcc-category/query/use-get-all-mcc-categories.query';
import { mccCategoryByIdAtom } from '@app/mcc-category/query/use-get-mcc-category-by-id.query';
import { accountCountAtom as onboardingAccountCountAtom } from '@app/onboarding/hook/use-is-onboarding-active.hook';
import { recurringCalendarAtom } from '@app/recurring/hook/use-recurring-calendar.hook';
import { enabledRulesAtom } from '@app/rule/constant/enabled-rules-atom.constant';
import { allRulesAtom } from '@app/rule/query/use-get-all-rules.query';
import { ruleByIdAtom } from '@app/rule/query/use-get-rule-by-id.query';
import { liquidBalanceAtom } from '@app/runway/query/use-liquid-balance.query';
import { runwayDriverSeriesAtom, runwaySeriesAtom } from '@app/runway/query/use-runway.query';
import { defaultAccountResultAtom, settingsAtom, settingsResultAtom } from '@app/settings/constants/settings-atoms.constant';
import { updateSettingsMutation } from '@app/settings/mutation/update-settings.mutation';
import { accountSyncAtom } from '@app/sync/hook/use-account-sync.hook';
import { syncTokenAtom } from '@app/sync/hook/use-sync-token.hook';
import { bankIntegrationByIdAtom } from '@app/sync/query/use-get-bank-integration-by-id.query';
import { bankIntegrationCountAtom } from '@app/sync/query/use-get-bank-integration-count.query';
import { tagsByIdsAtom } from '@app/tag/query/use-get-tag-by-ids.query';
import { searchTagsAtom } from '@app/tag/query/use-search-tags.query';
import { tagUsageAtom } from '@app/tag/query/use-tags-with-usage.query';
import { TagService } from '@app/tag/service/tag.service';
import { refundsTotalAtom } from '@app/transaction/constant/refunds-total-atom.constant';
import { consolidationSourcesAtom } from '@app/transaction/query/use-get-consolidation-sources.query';
import { statisticsByCategoryAtom } from '@app/transaction/query/use-get-statistics-by-category.query';
import { statisticsByTagAtom } from '@app/transaction/query/use-get-statistics-by-tag.query';
import { statisticsTransactionsAtom } from '@app/transaction/query/use-get-statistics-transactions.query';
import {
    periodComparisonIncomeAndExpensesAtom,
    totalIncomeAndExpensesAtom
} from '@app/transaction/query/use-get-total-income-and-expenses.query';
import { transactionByIdAtom } from '@app/transaction/query/use-get-transaction-by-id.query';
import { transactionCountAtom } from '@app/transaction/query/use-get-transaction-count.query';
import { transactionsAtom } from '@app/transaction/query/use-get-transactions.query';
import { uncategorizedTransactionCountAtom } from '@app/transaction/query/use-get-uncategorized-transaction-count.query';
import { uncategorizedTransactionsAtom } from '@app/transaction/query/use-get-uncategorized-transactions.query';
import { similarStatsAtom } from '@app/transaction/query/use-transaction-info-similar-stats.query';
import { hasYieldAtom } from '@app/yield/constant/has-yield-atom.constant';
import { hasYieldFamily } from '@app/yield/constant/has-yield-family-atom.constant';
import { yieldPayoutsFamily } from '@app/yield/constant/yield-payouts-family-atom.constant';
import { yieldPeriodEarnedFamily } from '@app/yield/constant/yield-period-earned-family-atom.constant';
import { yieldPriceJobsFamily } from '@app/yield/constant/yield-price-jobs-family-atom.constant';
import { yieldSummaryFamily } from '@app/yield/constant/yield-summary-family-atom.constant';
import {
    categorizeInboxEngineService,
    CategorizeInboxLabelKindEnum,
    CategorizeInboxService,
    TransactionCategorizeInboxRepository
} from '@budgie/categorization';
import {
    AccountDebtTypeEnum,
    AccountEntityTable,
    AccountTypeEnum,
    BudgetKindEnum,
    BudgetLimitSourceEnum,
    BudgetPeriodEnum,
    DEFAULT_TRANSACTION_FILTER,
    Db,
    InstrumentEntityTable,
    InstrumentTypeEnum,
    LanguageEnum,
    PERSONAL_SYNC_ZONE,
    RunwayDriverDimensionEnum,
    TransactionEntityTable,
    TransactionTagsEntityTable,
    TransactionTypeEnum,
    YieldKindEnum
} from '@budgie/contracts';
import * as schema from '@budgie/contracts/schema';
import { AccountService } from '@budgie/ledger';
import { YieldRangeEnum } from '@budgie/market';
import { describe, expect, it } from '@effect/vitest';
import { eq, getTableColumns, getTableName, sql } from 'drizzle-orm';
import * as Clock from 'effect/Clock';
import * as Effect from 'effect/Effect';
import * as AsyncResult from 'effect/reactivity/AsyncResult';
import * as AtomRegistry from 'effect/reactivity/AtomRegistry';
import * as TestClock from 'effect/testing/TestClock';

import { seed, seedDailyPrice, seedLedgerBalance, testDb, TestClockLayer } from '../../harness';
import { liveAtomClock, liveStatements, testAtomRuntime } from '../../harness/scenario/test-runtime';

import type { SQLiteTable } from 'drizzle-orm/sqlite-core';
import type * as Atom from 'effect/reactivity/Atom';

type LiveAtom = Atom.Atom<AsyncResult.AsyncResult<unknown, unknown>>;

const BASE_INSTRUMENT_ID = 1;
const { EN } = LanguageEnum;
const NOW = Date.now();

const BUDGET_KEY = {
    id: 1,
    kind: BudgetKindEnum.MAIN,
    period: BudgetPeriodEnum.MONTHLY,
    periodStartDay: 1,
    useLastDayOfMonth: false,
    limitSource: BudgetLimitSourceEnum.FIXED,
    instrumentId: BASE_INSTRUMENT_ID,
    overallLimit: 100_000_000,
    otherLimit: 0,
    tagId: null,
    syncZone: PERSONAL_SYNC_ZONE,
    periodAnchorMs: null,
    startsAtMs: null,
    endsAtMs: null,
    dayStart: NOW
};
const YIELD_KEY = {
    range: YieldRangeEnum.ALL,
    positionAccountId: null,
    instrumentId: null,
    group: null,
    baseInstrumentId: BASE_INSTRUMENT_ID
};
const FLUSH_WAIT = '120 millis';
const tablesByName = new Map<string, SQLiteTable>(Object.values(schema).map(table => [getTableName(table), table]));

const seedFixture = Effect.gen(function* () {
    const account = yield* seed.account({ title: 'Live atom card' });
    yield* seed.sync({ accountId: account.id });
    const integration = yield* seed.bankIntegration();
    const category = yield* seed.category('Groceries');
    const tag = yield* seed.tag('weekly');
    const expense = yield* seed.manualExpense({ accountId: account.id, amount: 5_000_000, operatedAt: new Date(NOW), title: 'Market' });

    const installmentAccount = yield* seed.account({
        title: 'Phone plan',
        type: AccountTypeEnum.DEBT,
        debtType: AccountDebtTypeEnum.INSTALLMENT
    });

    yield* testDb.update(AccountEntityTable).set({ installmentCount: 12 }).where(eq(AccountEntityTable.id, installmentAccount.id));
    yield* seed.transactionTag(expense.id, tag.id);
    yield* seedLedgerBalance(account.id, 100_000_000);

    const yieldCoin = yield* seed.instrument({ code: 'LIVEY', name: 'Live yield', symbol: 'LIVEY', type: InstrumentTypeEnum.CRYPTO });
    const yieldWallet = yield* seed.account({ title: 'Live yield wallet', type: AccountTypeEnum.CRYPTO_SYNC, instrumentId: yieldCoin.id });
    const reward = yield* seed.manualExpense({
        accountId: yieldWallet.id,
        amount: 1_000_000,
        operatedAt: new Date(NOW),
        type: TransactionTypeEnum.INCOME
    });

    yield* testDb.update(TransactionEntityTable).set({ yieldKind: YieldKindEnum.STAKING }).where(eq(TransactionEntityTable.id, reward.id));

    return { account, installmentAccount, integrationId: integration.id, category, tag, expense, yieldCoin, yieldWallet };
});

const liveAtoms = ({
    account,
    installmentAccount,
    integrationId,
    category,
    tag,
    expense,
    yieldCoin,
    yieldWallet
}: Effect.Success<typeof seedFixture>): Record<string, LiveAtom> => ({
    accountBalance: accountBalanceAtom(account.id),
    archivedAccountBalance: archivedAccountBalanceAtom(account.id),
    archivedAccounts: archivedAccountsAtom,
    unitInstrumentBalance: unitInstrumentBalanceAtom(BASE_INSTRUMENT_ID),
    debtAccountManualSettledAmount: debtAccountManualSettledAmountAtom(installmentAccount.id),
    debtAccountProgress: debtAccountProgressAtom(installmentAccount.id),
    accountById: accountByIdAtom(account.id),
    accountsByIntegrationId: accountsByIntegrationIdAtom(integrationId),
    homeAccountRows: homeAccountRowsAtom(BASE_INSTRUMENT_ID),
    inactiveAccounts: inactiveAccountsAtom,
    netWorth: netWorthAtom(BASE_INSTRUMENT_ID),
    searchAccounts: searchAccountsAtom(''),
    accountCount: accountCountAtom,
    searchAccountsSorted: searchAccountsSortedAtom(['', {}]),
    suggestedBudgetTemplate: suggestedBudgetTemplateAtom({ nowTimestamp: NOW, baseInstrumentId: BASE_INSTRUMENT_ID }),
    genericBudgetTemplate: genericBudgetTemplateAtom('USD'),
    activeBudget: activeBudgetAtom,
    activeBudgetWidget: activeBudgetWidgetAtom(EN),
    budgetCategoryLimits: budgetCategoryLimitsAtom(1),
    budgetProjection: budgetProjectionAtom(BUDGET_KEY),
    budgetSpent: budgetSpentAtom(BUDGET_KEY),
    uncategorizedRows: uncategorizedRowsAtom(DEFAULT_TRANSACTION_FILTER),
    untaggedRows: untaggedRowsAtom(DEFAULT_TRANSACTION_FILTER),
    categoryEvidence: categoryEvidenceAtom,
    tagEvidence: tagEvidenceAtom,
    atmCashWithdrawalTransactionIds: atmCashWithdrawalTransactionIdsAtom([[expense.id], []]),
    categoryById: categoryByIdAtom([category.id, EN]),
    nonSystemCategories: nonSystemCategoriesAtom([EN, PERSONAL_SYNC_ZONE]),
    searchCategories: searchCategoriesAtom(['', true, EN, PERSONAL_SYNC_ZONE]),
    categoryUsage: categoryUsageAtom,
    exchangeRatesUpdatedAt: exchangeRatesUpdatedAtAtom,
    rateByBaseAndQuoteIds: rateByBaseAndQuoteIdsAtom([BASE_INSTRUMENT_ID, 2]),
    installmentPlanSchedule: installmentPlanScheduleAtom(installmentAccount.id),
    instrumentById: instrumentByIdAtom(BASE_INSTRUMENT_ID),
    instrumentsByType: instrumentsByTypeAtom(InstrumentTypeEnum.FIAT),
    instrumentPositionEntries: instrumentPositionEntriesAtom([[BASE_INSTRUMENT_ID], BASE_INSTRUMENT_ID]),
    latestMarketDataJob: latestMarketDataJobAtom([BASE_INSTRUMENT_ID, 2]),
    marketPriceCount: marketPriceCountAtom([BASE_INSTRUMENT_ID, 2]),
    recentMarketPrices: recentMarketPricesAtom([BASE_INSTRUMENT_ID, 2]),
    allMccCategories: allMccCategoriesAtom,
    mccCategoryById: mccCategoryByIdAtom(1),
    onboardingAccountCount: onboardingAccountCountAtom,
    enabledRules: enabledRulesAtom,
    allRules: allRulesAtom(EN),
    ruleById: ruleByIdAtom(1),
    liquidBalance: liquidBalanceAtom([BASE_INSTRUMENT_ID, true]),
    runwaySeries: runwaySeriesAtom([BASE_INSTRUMENT_ID, true]),
    runwayDriverSeries: runwayDriverSeriesAtom([BASE_INSTRUMENT_ID, RunwayDriverDimensionEnum.CATEGORY, EN, true]),
    settings: settingsResultAtom,
    defaultAccount: defaultAccountResultAtom,
    accountSync: accountSyncAtom(account.id),
    syncToken: syncTokenAtom(account.id),
    bankIntegrationById: bankIntegrationByIdAtom(integrationId),
    bankIntegrationCount: bankIntegrationCountAtom,
    tagsByIds: tagsByIdsAtom([tag.id]),
    searchTags: searchTagsAtom(''),
    tagUsage: tagUsageAtom,
    refundsTotal: refundsTotalAtom([expense.id, EN]),
    recurringCalendar: recurringCalendarAtom([new Date(NOW).getFullYear(), new Date(NOW).getMonth(), NOW]),
    consolidationSources: consolidationSourcesAtom([expense.id, EN]),
    statisticsByCategory: statisticsByCategoryAtom(DEFAULT_TRANSACTION_FILTER, [BASE_INSTRUMENT_ID, EN]),
    statisticsByTag: statisticsByTagAtom(DEFAULT_TRANSACTION_FILTER, BASE_INSTRUMENT_ID),
    statisticsTransactions: statisticsTransactionsAtom([
        { type: null, date: null, categoryIds: null, excludedCategoryIds: null, tagIds: null, accountIds: null, amount: null },
        EN,
        20
    ]),
    totalIncomeAndExpenses: totalIncomeAndExpensesAtom(DEFAULT_TRANSACTION_FILTER, BASE_INSTRUMENT_ID),
    periodComparisonIncomeAndExpenses: periodComparisonIncomeAndExpensesAtom(
        { ...DEFAULT_TRANSACTION_FILTER, date: { from: new Date(NOW - 86_400_000), to: new Date(NOW) } },
        [BASE_INSTRUMENT_ID, NOW - 172_800_000, NOW - 86_400_000]
    ),
    transactionById: transactionByIdAtom([expense.id, EN]),
    transactionCount: transactionCountAtom(DEFAULT_TRANSACTION_FILTER),
    transactions: transactionsAtom(DEFAULT_TRANSACTION_FILTER, [EN, 20]),
    uncategorizedTransactionCount: uncategorizedTransactionCountAtom(DEFAULT_TRANSACTION_FILTER),
    uncategorizedTransactions: uncategorizedTransactionsAtom(DEFAULT_TRANSACTION_FILTER, [EN, 20]),
    similarStats: similarStatsAtom({
        transactionId: expense.id,
        type: TransactionTypeEnum.EXPENSE,
        operatedAt: new Date(NOW),
        title: expense.title,
        comment: '',
        accountId: account.id,
        categoryId: category.id,
        months: 6
    }),
    hasYield: hasYieldAtom,
    hasYieldFor: hasYieldFamily({ positionAccountId: yieldWallet.id, instrumentId: null }),
    yieldSummary: yieldSummaryFamily(YIELD_KEY),
    yieldPayouts: yieldPayoutsFamily([YIELD_KEY, false, EN, 20]),
    yieldPriceJobs: yieldPriceJobsFamily([yieldCoin.id]),
    yieldPeriodEarned: yieldPeriodEarnedFamily(['2000-01-01', '2100-01-01', BASE_INSTRUMENT_ID])
});

const readTables = (statements: readonly string[]) =>
    new Set(
        statements
            .flatMap(statement => [...statement.matchAll(/\b(?:from|join)\s+"?(\w+)"?/giu)].map(match => match[1]))
            .filter(tableName => tablesByName.has(tableName))
    );

const touch = (table: SQLiteTable) =>
    Db.query(database =>
        database
            .update(table)
            .set(Object.fromEntries(Object.entries(getTableColumns(table)).slice(0, 1)))
            .where(sql`0`)
    );

const withLiveRegistry = <A, E, R>(use: (registry: AtomRegistry.AtomRegistry) => Effect.Effect<A, E, R>) =>
    Effect.acquireUseRelease(
        Effect.map(Clock.Clock, clock => AtomRegistry.make({ initialValues: [[liveAtomClock, clock]] })),
        registry =>
            Effect.andThen(
                Effect.sync(() => registry.mount(testAtomRuntime)),
                use(registry)
            ),
        registry => Effect.sync(() => void registry.dispose())
    );

const inLiveRuntime = <A, E, R>(registry: AtomRegistry.AtomRegistry, effect: Effect.Effect<A, E, R>) =>
    Effect.flatMap(AtomRegistry.getResult(registry, testAtomRuntime), services => Effect.provideContext(effect, services));

const settle = (registry: AtomRegistry.AtomRegistry, atoms: readonly LiveAtom[]) =>
    Effect.andThen(
        TestClock.adjust(FLUSH_WAIT),
        Effect.forEach(atoms, atom => Effect.exit(AtomRegistry.getResult(registry, atom, { suspendOnWaiting: true })), { discard: true })
    );

const mountAndTraceReads = (registry: AtomRegistry.AtomRegistry, atoms: Record<string, LiveAtom>) =>
    Effect.forEach(Object.entries(atoms), ([name, atom]) =>
        Effect.gen(function* () {
            liveStatements.length = 0;
            registry.mount(atom);
            const exit = yield* Effect.exit(AtomRegistry.getResult(registry, atom));

            return { name, atom, reads: readTables(liveStatements), isSuccess: exit._tag === 'Success' };
        })
    );

describe('generic/live-atom-refresh', () => {
    it.effect('refreshes every live atom after a write to each table its SQL reads', () =>
        withLiveRegistry(registry =>
            Effect.gen(function* () {
                const fixture = yield* inLiveRuntime(registry, seedFixture);
                const mounted = yield* mountAndTraceReads(registry, liveAtoms(fixture));
                const readTableNames = new Set(mounted.flatMap(({ reads }) => [...reads]));
                const staleReads: string[] = [];

                yield* settle(
                    registry,
                    mounted.map(({ atom }) => atom)
                );

                yield* Effect.forEach(
                    [...tablesByName].filter(([tableName]) => readTableNames.has(tableName)),
                    ([tableName, table]) =>
                        Effect.gen(function* () {
                            const before = mounted.map(({ atom }) => registry.get(atom));

                            yield* inLiveRuntime(registry, touch(table));
                            yield* settle(
                                registry,
                                mounted.map(({ atom }) => atom)
                            );

                            mounted.forEach(({ name, atom, reads }, index) => {
                                if (reads.has(tableName) && registry.get(atom) === before[index]) {
                                    staleReads.push(`${name} <- ${tableName}`);
                                }
                            });
                        })
                );

                expect(mounted.filter(({ isSuccess }) => !isSuccess).map(({ name }) => name)).toEqual([]);
                expect(mounted.filter(({ reads }) => reads.size === 0).map(({ name }) => name)).toEqual([]);
                expect(staleReads).toEqual([]);
            })
        ).pipe(Effect.provide(TestClockLayer))
    );

    it.effect('recomputes the yield summary after a price-only write', () =>
        withLiveRegistry(registry =>
            Effect.gen(function* () {
                const { yieldCoin } = yield* inLiveRuntime(registry, seedFixture);
                const read = Effect.andThen(
                    TestClock.adjust(FLUSH_WAIT),
                    AtomRegistry.getResult(registry, yieldSummaryFamily(YIELD_KEY), { suspendOnWaiting: true })
                );

                yield* TestClock.setTime(NOW);
                registry.mount(yieldSummaryFamily(YIELD_KEY));
                const before = yield* read;

                yield* inLiveRuntime(
                    registry,
                    seedDailyPrice(yieldCoin.id, BASE_INSTRUMENT_ID, new Date(NOW).toISOString().slice(0, 10), 2)
                );
                const after = yield* read;

                expect(after).not.toBe(before);
                expect(before.cryptoRewardsToday?.value).toBe(0);
                expect(after.cryptoRewardsToday?.value).toBe(2);
            })
        ).pipe(Effect.provide(TestClockLayer))
    );

    it.effect('keeps settings when only accounts or instruments change', () =>
        withLiveRegistry(registry =>
            Effect.gen(function* () {
                registry.mount(settingsResultAtom);
                registry.mount(settingsAtom);
                yield* settle(registry, [settingsResultAtom]);
                const beforeResult = registry.get(settingsResultAtom);
                const beforeSettings = registry.get(settingsAtom);

                yield* inLiveRuntime(registry, touch(AccountEntityTable));
                yield* settle(registry, [settingsResultAtom]);

                expect(registry.get(settingsResultAtom)).toBe(beforeResult);
                expect(registry.get(settingsAtom)).toBe(beforeSettings);

                yield* inLiveRuntime(registry, touch(InstrumentEntityTable));
                yield* settle(registry, [settingsResultAtom]);

                expect(registry.get(settingsAtom)).toBe(beforeSettings);
            })
        ).pipe(Effect.provide(TestClockLayer))
    );

    it.effect('shows owning-service writes in the live values', () =>
        withLiveRegistry(registry =>
            Effect.gen(function* () {
                const inactive = yield* seed.account({ title: 'Dormant', isActive: false });
                const read = <A, E>(atom: Atom.Atom<AsyncResult.AsyncResult<A, E>>) =>
                    Effect.andThen(TestClock.adjust(FLUSH_WAIT), AtomRegistry.getResult(registry, atom, { suspendOnWaiting: true }));

                registry.mount(settingsResultAtom);
                registry.mount(inactiveAccountsAtom);
                registry.mount(searchTagsAtom(''));

                expect((yield* read(settingsResultAtom))?.showCents).toBe(true);
                expect((yield* read(inactiveAccountsAtom)).map(({ id }) => id)).toEqual([inactive.id]);
                expect(yield* read(searchTagsAtom(''))).toEqual([]);

                yield* inLiveRuntime(
                    registry,
                    Effect.all([
                        updateSettingsMutation({ showCents: false }),
                        Effect.flatMap(AccountService, accountService => accountService.activateById(inactive.id)),
                        Effect.flatMap(TagService, tagService => tagService.create({ title: 'travel' }, null, null))
                    ])
                );

                expect((yield* read(settingsResultAtom))?.showCents).toBe(false);
                expect(yield* read(inactiveAccountsAtom)).toEqual([]);
                expect((yield* read(searchTagsAtom(''))).map(({ title }) => title)).toEqual(['travel']);
            })
        ).pipe(Effect.provide(TestClockLayer))
    );

    it.effect('regroups only the assigned payments and matches a full rebuild', () =>
        withLiveRegistry(registry =>
            Effect.gen(function* () {
                const { TAG } = CategorizeInboxLabelKindEnum;
                const account = yield* seed.account({ title: 'Inbox card' });
                const tag = yield* seed.tag('inbox');
                const expense = (title: string) =>
                    seed.manualExpense({ accountId: account.id, amount: 5_000_000, operatedAt: new Date(NOW), title });

                yield* Effect.forEach(['Billa', 'Billa', 'Hofer', 'Spar'], expense, { discard: true });

                const clustersAtom = categorizeInboxClustersAtom(TAG, DEFAULT_TRANSACTION_FILTER, NOW);
                const read = Effect.andThen(
                    TestClock.adjust(FLUSH_WAIT),
                    AtomRegistry.getResult(registry, clustersAtom, { suspendOnWaiting: true })
                );
                registry.mount(clustersAtom);
                const before = yield* read;

                yield* inLiveRuntime(registry, touch(TransactionEntityTable));
                expect(yield* read).toBe(before);

                const [assigned] = before.clusters.filter(({ displayTitle }) => displayTitle === 'Billa');
                yield* inLiveRuntime(
                    registry,
                    Effect.flatMap(CategorizeInboxService, inbox => inbox.assign(TAG, [{ ...assigned, labelId: tag.id }]))
                );
                const after = yield* read;
                const rows = yield* inLiveRuntime(
                    registry,
                    Effect.flatMap(TransactionCategorizeInboxRepository, repository =>
                        repository.findUntaggedRows(DEFAULT_TRANSACTION_FILTER)
                    )
                );

                expect(after.clusters).toEqual(categorizeInboxEngineService.buildClusters(rows, after.context, new Date(NOW)));
                expect(after.clusters.map(({ displayTitle }) => displayTitle).sort()).toEqual(['Hofer', 'Spar']);
                expect(after.clusters.every(cluster => before.clusters.includes(cluster))).toBe(true);

                yield* inLiveRuntime(registry, seed.transactionTag((yield* expense('Spar')).id, tag.id));
                yield* inLiveRuntime(registry, touch(TransactionTagsEntityTable));
                expect((yield* read).clusters.find(({ displayTitle }) => displayTitle === 'Spar')?.candidateLabelIds).toEqual([tag.id]);

                yield* inLiveRuntime(registry, updateSettingsMutation({ defaultInstrumentId: 2 }));
                expect((yield* read).context.defaultInstrumentId).toBe(2);
            })
        ).pipe(Effect.provide(TestClockLayer))
    );

    it.effect('stops the cash withdrawal lookup for payment lists that left the screen', () =>
        withLiveRegistry(registry =>
            Effect.gen(function* () {
                const { expense } = yield* inLiveRuntime(registry, seedFixture);
                const lookupAtom = atmCashWithdrawalTransactionIdsAtom([[expense.id], [expense.id]]);
                const unmount = registry.mount(lookupAtom);

                yield* settle(registry, [lookupAtom]);
                unmount();
                yield* Effect.callback<void>(resume => {
                    setImmediate(() => {
                        resume(Effect.void);
                    });
                });
                liveStatements.length = 0;
                yield* inLiveRuntime(registry, touch(AccountEntityTable));
                yield* TestClock.adjust(FLUSH_WAIT);

                expect(liveStatements.filter(statement => statement.includes('active_cash_accounts'))).toEqual([]);
            })
        ).pipe(Effect.provide(TestClockLayer))
    );
});
