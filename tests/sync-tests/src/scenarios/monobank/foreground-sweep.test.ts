import { DatabaseMigrationService } from '@app/@generic/drizzle/service/database-migration.service';
import { BackgroundTaskCoordinatorService } from '@app/@generic/service/background-task-coordinator.service';
import { RecurringReminderService } from '@app/recurring/service/recurring-reminder.service';
import { SiriCatalogService } from '@app/siri/service/siri-catalog.service';
import { AppDataSyncService } from '@app/sync/service/app-data-sync.service';
import { BackgroundSyncSessionService } from '@app/sync/service/background-sync-session.service';
import { WalletCaptureImportService } from '@app/wallet-capture/service/wallet-capture-import.service';
import { BudgetPeriodCloseService, BudgetService, BudgetSinkingFundRepository, BudgetPeriodSnapshotRepository } from '@budgie/budget';
import {
    AccountRepository,
    AccountTypeEnum,
    TransactionEntityTable,
    SettingsEntityTable,
    BudgetPeriodEnum,
    MccCategoryEntityTable,
    PRECISION,
    ExternalSourceEnum,
    RecurringCadenceUnitEnum,
    RecurringSeriesKindEnum,
    RecurringSeriesTransactionEntityTable,
    SettingsRepository,
    SyncModeEnum,
    SyncRepository,
    SyncStatusEnum
} from '@budgie/contracts';
import { RecurringRefreshService, RecurringService } from '@budgie/recurring';
import { MONOBANK_RATE_LIMIT_MS, ResyncService } from '@budgie/sync';
import { afterEach, describe, expect, it, vi } from '@effect/vitest';
import { eq, isNull } from 'drizzle-orm';
import * as Deferred from 'effect/Deferred';
import * as Effect from 'effect/Effect';
import * as Fiber from 'effect/Fiber';
import * as Queue from 'effect/Queue';
import * as TestClock from 'effect/testing/TestClock';
import { HttpResponse, http } from 'msw';

import {
    buildMonobank,
    fetchPersistedMonobankTransactions,
    fetchSyncById,
    MonobankSyncService,
    seed,
    testDb,
    TestClockLayer,
    Workload
} from '../../harness';
import { mockServer } from '../../harness/scenario/mock-server';
import { testRuntime } from '../../harness/scenario/test-runtime';
import { walletCaptureNativeStub } from '../../harness/wallet-capture/wallet-capture-app-intents.stub';
import { walletCaptureBuild, walletCaptureSeedAccount } from '../../harness/wallet-capture/wallet-capture-import.harness';

const liveLinks = Effect.suspend(() =>
    testDb.select().from(RecurringSeriesTransactionEntityTable).where(isNull(RecurringSeriesTransactionEntityTable.deletedAt))
);

const createSubscription = Effect.fnUntraced(function* (instrumentId: number) {
    return yield* (yield* RecurringService).createManual({
        kind: RecurringSeriesKindEnum.EXPENSE,
        title: 'NETFLIX',
        amount: 12 * PRECISION,
        instrumentId,
        cadenceUnit: RecurringCadenceUnitEnum.MONTH,
        cadenceInterval: 1,
        anchorDate: yesterday,
        reminderDaysBefore: 0
    });
});

const statementEndpoint = 'https://api.monobank.ua/personal/statement/:account/:from/:to';
const start = new Date(2026, 4, 2, 12).getTime();
const yesterday = new Date(start - 86_400_000);
const initialize = Effect.gen(function* () {
    yield* TestClock.setTime(start);
    const clock = yield* Effect.clockWith(Effect.succeed);
    vi.spyOn(Date, 'now').mockImplementation(() => clock.currentTimeMillisUnsafe());
});

const advance = Effect.fnUntraced(function* (count: number, duration: number = MONOBANK_RATE_LIMIT_MS) {
    for (let step = 0; step < count; step += 1) {
        yield* TestClock.withLive(Effect.sleep(15));
        yield* TestClock.adjust(duration);
    }
    yield* TestClock.withLive(Effect.sleep(15));
});

const launch = Effect.gen(function* () {
    const workload = yield* Workload;
    const service = yield* AppDataSyncService;
    const startup = yield* workload.run(service.sync()).pipe(Effect.timeout('5 seconds'), Effect.forkChild);
    yield* advance(5, 1_000);

    return yield* Fiber.join(startup);
});

const createSync = Effect.fnUntraced(function* (externalId: string, input: Partial<Parameters<typeof seed.sync>[0]> = {}) {
    const account = yield* seed.account({ type: AccountTypeEnum.BANK_SYNC, externalId, externalSource: ExternalSourceEnum.MONOBANK });

    return yield* seed.sync({ accountId: account.id, forwardSyncFromAt: yesterday, ...input });
});

const mockStatements = (events: string[], failures = 0) => {
    mockServer.use(
        http.get(statementEndpoint, ({ params }) => {
            events.push(String(params['account']));

            return events.length <= failures ? new HttpResponse(null, { status: 503 }) : HttpResponse.json([]);
        })
    );
};

const seedPair = Effect.fnUntraced(function* (events: string[]) {
    yield* createSync('first');
    yield* createSync('second', { forwardSyncedAt: yesterday });
    mockStatements(events);
});

const seedBudget = Effect.gen(function* () {
    const budgetService = yield* BudgetService;
    const snapshots = yield* BudgetPeriodSnapshotRepository;
    const funds = yield* BudgetSinkingFundRepository;
    const category = yield* seed.category('Monthly insurance');
    yield* testDb.update(MccCategoryEntityTable).set({ defaultCategoryId: category.id }).where(eq(MccCategoryEntityTable.mcc, '5411'));
    const budget = yield* budgetService.createBudget({
        name: 'Monthly',
        period: BudgetPeriodEnum.MONTHLY,
        periodStartDay: 1,
        useLastDayOfMonth: false,
        overallLimit: 1000 * PRECISION,
        otherLimit: 0,
        instrumentId: 1,
        categoryLimits: [],
        isAutoTuneEnabled: false
    });
    yield* snapshots.create(
        {
            budgetId: budget.id,
            periodStart: new Date(2026, 2, 1),
            periodEnd: new Date(2026, 3, 1, 0, 0, -1),
            overallLimit: budget.overallLimit,
            overallSpent: 0,
            otherLimit: 0,
            otherSpent: 0,
            otherCarriedIn: 0,
            otherRolloverMode: budget.otherRolloverMode,
            isReconstructed: false
        },
        []
    );
    yield* funds.create({
        budgetId: budget.id,
        name: 'Insurance',
        categoryId: category.id,
        dueAt: new Date(2026, 2, 31),
        repeatEveryMonths: 12,
        fundedAmount: 100 * PRECISION,
        targetAmount: 100 * PRECISION
    });

    return budget.id;
});

describe('monobank/foreground-sweep', () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    it.effect.each(['short', 'long', 'two-account'])('refreshes accounts after a %s suspension before closing April', duration =>
        Effect.gen(function* () {
            yield* initialize;
            const workload = yield* Workload;
            const service = yield* AppDataSyncService;
            const budgetId = yield* seedBudget;
            const funds = yield* BudgetSinkingFundRepository;
            const snapshots = yield* BudgetPeriodSnapshotRepository;
            const requests: string[] = [];
            const short = duration !== 'long';
            const evening = short ? new Date(2026, 3, 30, 23, 59) : new Date(2026, 3, 30, 20);
            const resumeAt = short ? new Date(2026, 4, 1, 0, 0, 30).getTime() : start;
            yield* TestClock.setTime(evening.getTime());
            yield* createSync('visited', { forwardSyncFromAt: evening });
            yield* createSync('waiting', { forwardSyncedAt: new Date(2026, 3, 29), forwardSyncFromAt: evening });
            if (duration === 'short') {
                yield* createSync('third', { forwardSyncedAt: new Date(2026, 3, 29, 1), forwardSyncFromAt: evening });
            }
            mockServer.use(
                http.get(statementEndpoint, ({ params }) => {
                    requests.push(String(params['account']));
                    const payment = buildMonobank.transaction({
                        id: 'overnight',
                        time: new Date(2026, 3, 30, 23, 59, 30).getTime() / 1000,
                        amount: -2500,
                        hold: false
                    });

                    return HttpResponse.json(
                        params['account'] === 'visited' && Number(params['from']) <= payment.time && Number(params['to']) >= payment.time
                            ? [payment]
                            : []
                    );
                })
            );
            yield* launch;
            yield* workload.interruptBackground;
            yield* TestClock.setTime(resumeAt);
            yield* launch;
            yield* workload.run(service.closeDuePeriods);
            yield* advance(4);
            const checkSettlement = Effect.gen(function* () {
                const [fund] = yield* funds.getByBudget(budgetId);
                const [snapshot] = yield* snapshots.findRecent(budgetId, 1);
                expect({ funded: fund.fundedAmount, covered: snapshot.otherFundCovered }).toEqual({
                    funded: 75 * PRECISION,
                    covered: 25 * PRECISION
                });
            });
            expect(requests).toEqual(duration === 'short' ? ['visited', 'waiting', 'third', 'visited'] : ['visited', 'waiting', 'visited']);
            yield* checkSettlement;
            yield* launch;
            yield* workload.run(service.closeDuePeriods);
            yield* advance(4);
            yield* checkSettlement;
        }).pipe(Effect.provide(TestClockLayer))
    );

    it.effect('waits for a statement covering midnight when the previous response arrived after midnight', () =>
        Effect.gen(function* () {
            yield* initialize;
            const midnight = new Date(2026, 4, 1).getTime();
            yield* TestClock.setTime(midnight - 2000);
            const started = yield* Deferred.make<void>();
            const release = yield* Deferred.make<void>();
            const service = yield* AppDataSyncService;
            const workload = yield* Workload;
            const close = vi.spyOn(yield* BudgetPeriodCloseService, 'closeDuePeriods');
            const payment = buildMonobank.transaction({ id: 'midnight-payment', time: midnight / 1000 - 1, amount: -2500, hold: false });
            yield* createSync('crossing', { forwardSyncFromAt: new Date(midnight - 60_000) });
            mockServer.use(
                http.get(statementEndpoint, ({ params }) =>
                    Number(params['to']) < payment.time
                        ? testRuntime.runPromise(
                              Deferred.succeed(started, undefined).pipe(
                                  Effect.andThen(Deferred.await(release)),
                                  Effect.as(HttpResponse.json([]))
                              )
                          )
                        : HttpResponse.json([payment])
                )
            );
            const startup = yield* Effect.forkChild(workload.run(service.sync()));
            yield* advance(5, 50);
            yield* Deferred.await(started);
            yield* TestClock.adjust(3000);
            yield* Deferred.succeed(release, undefined);
            yield* Fiber.join(startup);
            yield* workload.run(service.closeDuePeriods);
            expect(close).not.toHaveBeenCalled();
            yield* advance(3);
            expect(yield* fetchPersistedMonobankTransactions).toHaveLength(1);
            expect(close).toHaveBeenCalledTimes(1);
        }).pipe(Effect.provide(TestClockLayer))
    );

    it.effect.each([true, false])('runs behind user work queued before Monobank (suspended: %s)', suspended =>
        Effect.gen(function* () {
            yield* initialize;
            const workload = yield* Workload;
            const service = yield* AppDataSyncService;
            const wallet = yield* WalletCaptureImportService;
            const budget = yield* BudgetPeriodCloseService;
            const siri = yield* SiriCatalogService;
            const events: string[] = [];
            yield* seedPair(events);
            if (suspended) {
                yield* launch;
                yield* workload.interruptBackground;
            }
            const draining = yield* Deferred.make<void>();
            vi.spyOn(wallet, 'drain').mockImplementationOnce(() =>
                Deferred.succeed(draining, undefined).pipe(Effect.andThen(workload.awaitQueuedUserWork), Effect.as([]))
            );
            vi.spyOn(budget, 'closeDuePeriods').mockImplementation(() => Effect.sync(() => void events.push('close')));
            vi.spyOn(siri, 'publish').mockImplementation(() => Effect.sync(() => void events.push('publish')));
            const user = yield* Effect.forkChild(
                Effect.andThen(Deferred.await(draining), workload.runUser(Effect.sync(() => events.push('user'))))
            );
            expect(yield* launch).toBe(false);
            yield* Fiber.join(user);
            yield* workload.run(service.closeDuePeriods);
            yield* advance(3);
            expect(events.slice(0, 3)).toEqual(suspended ? ['first', 'user', 'second'] : ['user', 'first', 'second']);
            expect(events.slice(3).sort()).toEqual(['close', 'publish']);
            expect(yield* service.isWithinForegroundCooldown).toBe(false);
        }).pipe(Effect.provide(TestClockLayer))
    );

    it.effect('starts cooldown at successful continuation completion', () =>
        Effect.gen(function* () {
            yield* initialize;
            const service = yield* AppDataSyncService;
            const events: string[] = [];
            yield* seedPair(events);
            yield* launch;
            expect(yield* service.isWithinForegroundCooldown).toBe(false);
            yield* advance(1);
            expect(events).toEqual(['first', 'second']);
            yield* advance(1, 59_000);
            expect(yield* service.isWithinForegroundCooldown).toBe(true);
            yield* advance(1, 1_000);
            expect(yield* service.isWithinForegroundCooldown).toBe(false);
        }).pipe(Effect.provide(TestClockLayer))
    );

    for (const failure of ['setup', 'pending read']) {
        it.effect(`releases waiters on a failed ${failure} without closing on a partial ledger`, () =>
            Effect.gen(function* () {
                yield* initialize;
                const workload = yield* Workload;
                const service = yield* AppDataSyncService;
                const monobank = yield* MonobankSyncService;
                const repository = yield* SyncRepository;
                const settings = yield* SettingsRepository;
                const budget = yield* BudgetPeriodCloseService;
                const close = vi.spyOn(budget, 'closeDuePeriods');
                const events: string[] = [];
                yield* seedPair(events);
                yield* launch;
                yield* workload.run(service.closeDuePeriods);
                const completion = yield* monobank.syncCompletion;
                if (!Effect.isEffect(completion)) {
                    return yield* Effect.die('Expected a pending foreground sweep');
                }
                const waiter = yield* Effect.forkChild(completion);
                if (failure === 'setup') {
                    vi.spyOn(settings, 'getSettings').mockReturnValueOnce(Effect.die('settings unavailable'));
                } else {
                    const { getPendingBackwardSync } = repository;
                    vi.spyOn(repository, 'getPendingBackwardSync')
                        .mockImplementationOnce(getPendingBackwardSync)
                        .mockReturnValueOnce(Effect.die('pending read unavailable'));
                }
                yield* advance(2);
                expect(waiter.pollUnsafe()).toBeDefined();
                expect(yield* monobank.syncCompletion).toBe(false);
                yield* workload.run(service.closeDuePeriods);
                expect(close).not.toHaveBeenCalled();
                expect(yield* service.isWithinForegroundCooldown).toBe(false);
                yield* launch;
                yield* workload.run(service.closeDuePeriods);
                yield* advance(3);
                expect(close).toHaveBeenCalledTimes(1);
            }).pipe(Effect.provide(TestClockLayer))
        );
    }

    it.effect('drains healthy credentials after a terminal rejection without closing partial results', () =>
        Effect.gen(function* () {
            yield* initialize;
            const workload = yield* Workload;
            const service = yield* AppDataSyncService;
            const budget = yield* BudgetPeriodCloseService;
            const close = vi.spyOn(budget, 'closeDuePeriods');
            const broken = yield* createSync('revoked', { token: 'revoked', errorCount: 3 });
            const healthy = yield* createSync('healthy', { token: 'other', forwardSyncedAt: yesterday });
            mockServer.use(
                http.get(statementEndpoint, ({ params }) =>
                    params['account'] === 'revoked' ? new HttpResponse(null, { status: 401 }) : HttpResponse.json([])
                )
            );
            yield* launch;
            yield* workload.run(service.closeDuePeriods);
            yield* advance(2);
            expect((yield* fetchSyncById(broken.id)).enabled).toBe(false);
            expect((yield* fetchSyncById(healthy.id)).forwardSyncedAt?.getTime()).toBeGreaterThanOrEqual(start);
            expect(close).not.toHaveBeenCalled();
            expect(yield* service.isWithinForegroundCooldown).toBe(false);
        }).pipe(Effect.provide(TestClockLayer))
    );

    it.effect('skips settlement if queued startup was interrupted before the first statement', () =>
        Effect.gen(function* () {
            yield* initialize;
            const service = yield* AppDataSyncService;
            const workload = yield* Workload;
            const close = vi.spyOn(yield* BudgetPeriodCloseService, 'closeDuePeriods');
            yield* createSync('waiting');
            mockStatements([]);
            yield* workload.run(service.closeDuePeriods);
            expect(close).not.toHaveBeenCalled();
            yield* launch;
            yield* workload.run(service.closeDuePeriods);
            expect(close).toHaveBeenCalledTimes(1);
        }).pipe(Effect.provide(TestClockLayer))
    );

    it.effect.each(['failed', 'interrupted'])('closes April when background sync recovers after foreground sync was %s', reason =>
        Effect.gen(function* () {
            yield* initialize;
            const coordinator = yield* BackgroundTaskCoordinatorService;
            const monobank = yield* MonobankSyncService;
            const workload = yield* Workload;
            const close = vi.spyOn(yield* BudgetPeriodCloseService, 'closeDuePeriods');
            vi.spyOn(yield* DatabaseMigrationService, 'migrate').mockReturnValue(Effect.void);
            const budgetId = yield* seedBudget;
            const evening = new Date(2026, 3, 30, 23, 55);
            yield* TestClock.setTime(evening.getTime());
            if (reason === 'interrupted') {
                yield* createSync('first', { forwardSyncFromAt: evening });
            }
            yield* createSync('paid', {
                forwardSyncFromAt: evening,
                forwardSyncedAt: new Date(2026, 3, 29),
                errorCount: reason === 'failed' ? 3 : 0
            });
            mockStatements([], reason === 'failed' ? 4 : 0);
            yield* launch;
            yield* workload.interruptBackground;
            const completion = yield* monobank.syncCompletion;
            expect(reason === 'failed' ? completion === false : Effect.isEffect(completion)).toBe(true);
            yield* TestClock.setTime(new Date(2026, 4, 1, 0, 10).getTime());
            const payment = buildMonobank.transaction({
                id: 'late',
                time: new Date(2026, 3, 30, 23, 59, 30).getTime() / 1000,
                amount: -2500,
                hold: false
            });
            mockServer.use(http.get(statementEndpoint, ({ params }) => HttpResponse.json(params['account'] === 'paid' ? [payment] : [])));
            const task = yield* Effect.forkChild(coordinator.run());
            yield* advance(4);
            yield* Fiber.join(task);
            expect(yield* fetchPersistedMonobankTransactions).toHaveLength(1);
            expect(close).toHaveBeenCalledTimes(1);
            const [fund] = yield* (yield* BudgetSinkingFundRepository).getByBudget(budgetId);
            const [snapshot] = yield* (yield* BudgetPeriodSnapshotRepository).findRecent(budgetId, 1);
            expect([fund.fundedAmount, snapshot.otherFundCovered]).toEqual([75 * PRECISION, 25 * PRECISION]);
        }).pipe(Effect.provide(TestClockLayer))
    );

    it.effect.each(['wide', 'exact', 'tie', 'manual', 'excluded', 'resumed', 'coordinator'])(
        'settles competing payments with %s arriving first or chosen',
        scenario =>
            Effect.gen(function* () {
                yield* initialize;
                const recurring = yield* RecurringService;
                const series = yield* createSubscription(1);
                const first = scenario === 'exact' ? 'exact' : 'wide';
                yield* createSync(first);
                yield* createSync(first === 'wide' ? 'exact' : 'wide', { forwardSyncedAt: yesterday });
                mockServer.use(
                    http.get(statementEndpoint, ({ params }) =>
                        HttpResponse.json([
                            buildMonobank.transaction({
                                id: String(params['account']),
                                description: 'NETFLIX',
                                time: start / 1000 - 3600,
                                amount: params['account'] === 'wide' && scenario !== 'tie' ? -1500 : -1200,
                                hold: false
                            })
                        ])
                    )
                );
                yield* launch;
                const [initial] = yield* liveLinks;
                expect(initial).toBeDefined();
                if (scenario === 'manual') {
                    yield* recurring.addTransaction(series.id, initial.transactionId);
                }
                if (scenario === 'excluded') {
                    yield* recurring.excludeTransaction(series.id, initial.transactionId);
                }
                if (scenario === 'resumed' || scenario === 'coordinator') {
                    yield* (yield* Workload).interruptBackground;
                    yield* advance(1, 900000);
                    if (scenario === 'resumed') {
                        yield* launch;
                    } else {
                        vi.spyOn(yield* DatabaseMigrationService, 'migrate').mockReturnValue(Effect.void);
                        const task = yield* Effect.forkChild((yield* BackgroundTaskCoordinatorService).run());
                        yield* advance(4);
                        yield* Fiber.join(task);
                    }
                }
                yield* advance(2);
                expect(yield* fetchPersistedMonobankTransactions).toHaveLength(2);
                yield* (yield* RecurringRefreshService).detect(new Date(Date.now()));
                const links = yield* liveLinks;
                const [left, right] = yield* testDb.select().from(TransactionEntityTable).orderBy(TransactionEntityTable.id);
                expect(links.filter(link => link.isExcluded).map(link => link.transactionId)).toEqual(
                    scenario === 'excluded' ? [left.id] : []
                );
                expect(links.filter(link => !link.isExcluded).map(link => link.transactionId)).toEqual(
                    scenario === 'tie' ? [] : [scenario === 'manual' || scenario === 'exact' ? left.id : right.id]
                );
            }).pipe(Effect.provide(TestClockLayer))
    );

    it.effect('matches a wallet capture while the next statement is still cooling down', () =>
        Effect.gen(function* () {
            yield* initialize;
            yield* seedPair([]);
            const account = yield* walletCaptureSeedAccount();
            yield* testDb.update(SettingsEntityTable).set({ defaultInstrumentId: account.instrumentId });
            yield* createSubscription(account.instrumentId);
            walletCaptureNativeStub.seed([
                walletCaptureBuild('8e3f58ae-cd1c-45c8-91da-e54a5c8ea111', {
                    accountId: account.id,
                    merchant: 'NETFLIX',
                    amount: 12,
                    capturedAt: new Date(start - 3600000).toISOString()
                })
            ]);
            yield* launch;
            expect(yield* liveLinks).toHaveLength(1);
        }).pipe(Effect.provide(TestClockLayer))
    );

    it.effect('closes April once every account has passed May 1 across short daily runs', () =>
        Effect.gen(function* () {
            yield* initialize;
            const budgetId = yield* seedBudget;
            const coordinator = yield* BackgroundTaskCoordinatorService;
            const snapshots = yield* BudgetPeriodSnapshotRepository;
            vi.spyOn(yield* DatabaseMigrationService, 'migrate').mockReturnValue(Effect.void);
            const evening = new Date(2026, 3, 30, 23, 55);
            for (const index of [0, 1, 2, 3]) {
                yield* createSync(String(index), {
                    forwardSyncFromAt: evening,
                    forwardSyncedAt: new Date(evening.getTime() + index * 1000)
                });
            }
            const payment = buildMonobank.transaction({ id: 'fourth', time: evening.getTime() / 1000 + 180, amount: -2500, hold: false });
            mockServer.use(http.get(statementEndpoint, ({ params }) => HttpResponse.json(params['account'] === '3' ? [payment] : [])));
            for (const day of [1, 2]) {
                yield* TestClock.setTime(new Date(2026, 4, day, 0, 10).getTime());
                const task = yield* Effect.forkChild(coordinator.run());
                yield* advance(4, 61000);
                yield* Fiber.join(task);
                const [snapshot] = yield* snapshots.findRecent(budgetId, 1);
                expect(snapshot.periodStart).toEqual(new Date(2026, day === 1 ? 2 : 3, 1));
                if (day === 2) {
                    expect(snapshot.otherFundCovered).toBe(25 * PRECISION);
                }
            }
        }).pipe(Effect.provide(TestClockLayer))
    );

    it.effect.each([true, false])(
        'isolates an unlinked oldest account even when the healthy one was added first (foreground %s)',
        foreground =>
            Effect.gen(function* () {
                yield* initialize;
                const events: string[] = [];
                const healthy = yield* createSync('healthy', { forwardSyncedAt: yesterday });
                const orphan = yield* createSync('unlinked', { token: 'other' });
                yield* (yield* AccountRepository).updateById(orphan.accountId, { integrationId: null });
                mockStatements(events);
                if (foreground) {
                    yield* launch;
                } else {
                    const task = yield* Effect.forkChild((yield* MonobankSyncService).sync(start + 130000));
                    yield* advance(3);
                    yield* Fiber.join(task);
                }
                expect(events).toEqual(['healthy']);
                expect(yield* fetchSyncById(healthy.id)).toMatchObject({ enabled: true, errorCount: 0, status: SyncStatusEnum.IDLE });
                expect(yield* fetchSyncById(orphan.id)).toMatchObject({ enabled: false, status: SyncStatusEnum.FAILED });
            }).pipe(Effect.provide(TestClockLayer))
    );

    it.effect('matches payments from successive batches before a stalled account recovers', () =>
        Effect.gen(function* () {
            yield* initialize;
            const recurring = yield* RecurringService;
            const refresh = vi.spyOn(yield* RecurringRefreshService, 'refresh');
            const matches = yield* Queue.bounded<void>(2);
            const awaitMatch = TestClock.withLive(Queue.take(matches).pipe(Effect.timeout('1 second')));
            const reschedule = vi
                .spyOn(yield* RecurringReminderService, 'reschedule')
                .mockReturnValue(Effect.asVoid(Queue.offer(matches, undefined)));
            for (const [index, title] of ['Insurance', 'Streaming'].entries()) {
                yield* createSync(title, { forwardSyncedAt: new Date(yesterday.getTime() + index * 1000) });
                yield* recurring.createManual({
                    kind: RecurringSeriesKindEnum.EXPENSE,
                    title,
                    amount: (25 + index) * PRECISION,
                    instrumentId: 1,
                    cadenceUnit: RecurringCadenceUnitEnum.MONTH,
                    cadenceInterval: 1,
                    anchorDate: yesterday,
                    reminderDaysBefore: 0
                });
            }
            yield* createSync('offline', { forwardSyncedAt: new Date(yesterday.getTime() + 2000) });
            mockServer.use(
                http.get(statementEndpoint, ({ params }) => {
                    const title = String(params['account']);

                    return title === 'offline'
                        ? new HttpResponse(null, { status: 429 })
                        : HttpResponse.json([
                              buildMonobank.transaction({
                                  id: title,
                                  description: title,
                                  time: start / 1000 - 3600,
                                  amount: title === 'Insurance' ? -2500 : -2600,
                                  hold: false
                              })
                          ]);
                })
            );
            yield* launch;
            const links = Effect.suspend(() => testDb.select().from(RecurringSeriesTransactionEntityTable));
            yield* awaitMatch;
            expect(yield* links).toHaveLength(1);
            yield* advance(1);
            yield* awaitMatch;
            expect(yield* links).toHaveLength(2);
            yield* advance(3);
            expect(reschedule).toHaveBeenCalledTimes(2);
            expect(refresh).not.toHaveBeenCalled();
        }).pipe(Effect.provide(TestClockLayer))
    );

    it.effect.each([503, 429])('matches healthy payments during HTTP %i and closes only once on recovery', status =>
        Effect.gen(function* () {
            yield* initialize;
            const workload = yield* Workload;
            const service = yield* AppDataSyncService;
            const close = vi.spyOn(yield* BudgetPeriodCloseService, 'closeDuePeriods');
            const publish = vi.spyOn(yield* SiriCatalogService, 'publish');
            const refresh = vi.spyOn(yield* RecurringRefreshService, 'refresh');
            const reschedule = vi.spyOn(yield* RecurringReminderService, 'reschedule').mockReturnValue(Effect.void);
            const requests: string[] = [];
            yield* createSync('healthy', { token: 'other' });
            yield* createSync('offline', { errorCount: 3, forwardSyncedAt: yesterday });
            yield* (yield* RecurringService).createManual({
                kind: RecurringSeriesKindEnum.EXPENSE,
                title: 'NETFLIX',
                amount: 25 * PRECISION,
                instrumentId: 1,
                cadenceUnit: RecurringCadenceUnitEnum.MONTH,
                cadenceInterval: 1,
                anchorDate: yesterday,
                reminderDaysBefore: 0
            });
            mockServer.use(
                http.get(statementEndpoint, ({ params }) => {
                    requests.push(String(params['account']));

                    return params['account'] === 'offline'
                        ? new HttpResponse(null, { status })
                        : HttpResponse.json([
                              buildMonobank.transaction({
                                  id: 'paid',
                                  description: 'NETFLIX',
                                  time: start / 1000 - 3600,
                                  amount: -2500,
                                  hold: false
                              })
                          ]);
                })
            );
            const run = Effect.gen(function* () {
                yield* launch;
                yield* workload.run(service.closeDuePeriods);
                yield* advance(3);
            });
            yield* run;
            expect(requests).toEqual(['healthy', ...Array.from({ length: status === 429 ? 3 : 4 }, () => 'offline')]);
            expect(yield* testDb.select().from(RecurringSeriesTransactionEntityTable)).toHaveLength(1);
            if (status === 429) {
                yield* advance(3);
                expect(requests).toHaveLength(7);
                expect(publish).not.toHaveBeenCalled();
                expect(reschedule).toHaveBeenCalledTimes(1);
            } else {
                yield* run;
                expect(publish).toHaveBeenCalledTimes(2);
                expect(reschedule).toHaveBeenCalledTimes(3);
            }
            expect(refresh).not.toHaveBeenCalled();
            expect(close).not.toHaveBeenCalled();
            expect(yield* service.isWithinForegroundCooldown).toBe(false);
            mockStatements(requests);
            yield* run;
            expect(close).toHaveBeenCalledTimes(1);
            expect(refresh).toHaveBeenCalledTimes(1);
            expect(yield* testDb.select().from(RecurringSeriesTransactionEntityTable)).toHaveLength(1);
        }).pipe(Effect.provide(TestClockLayer))
    );

    it.effect('retries exhausted accounts only on a new foreground entry without starving unvisited rows', () =>
        Effect.gen(function* () {
            yield* initialize;
            const requests: string[] = [];
            const broken = yield* createSync('offline', { errorCount: 3 });
            yield* createSync('waiting', { forwardSyncedAt: yesterday });
            yield* createSync('last', { forwardSyncedAt: new Date(yesterday.getTime() + 1000) });
            mockStatements(requests, 4);
            yield* launch;
            yield* advance(1);
            expect(requests).toEqual(['offline', 'offline', 'offline', 'offline', 'waiting']);
            yield* launch;
            yield* advance(5);
            expect(requests.slice(4)).toEqual(['waiting', 'last', 'offline']);
            expect((yield* fetchSyncById(broken.id)).status).toBe(SyncStatusEnum.IDLE);
        }).pipe(Effect.provide(TestClockLayer))
    );

    it.effect('retains progress on a second token when another launch joins a live sweep', () =>
        Effect.gen(function* () {
            yield* initialize;
            const accounts = ['first', 'independent', 'third', 'fourth', 'fifth'];
            const requests: string[] = [];
            yield* Effect.forEach(accounts, (account, index) =>
                createSync(account, {
                    token: index === 1 ? 'independent' : 'shared',
                    forwardSyncedAt: new Date(yesterday.getTime() + index * 1000)
                })
            );
            mockStatements(requests);
            expect(yield* launch).toBe(true);
            yield* advance(1, 5_000);
            expect(yield* launch).toBe(true);
            expect(requests).toEqual(accounts.slice(0, 2));
            yield* advance(7);
            expect(requests).toEqual(accounts);
        }).pipe(Effect.provide(TestClockLayer))
    );

    it.effect('refreshes an independent stale token on reentry during a live backfill', () =>
        Effect.gen(function* () {
            yield* initialize;
            const requests: string[] = [];
            yield* createSync('current', { token: 'independent' });
            yield* createSync('history', {
                token: 'history',
                mode: SyncModeEnum.BACKWARD,
                backwardSyncFromAt: new Date(start),
                backwardSyncLimitAt: new Date(2025, 11, 1)
            });
            mockStatements(requests);
            yield* launch;
            yield* launch;
            yield* advance(2);
            expect(requests.filter(account => account === 'current')).toHaveLength(1);
            yield* launch;
            expect(requests.filter(account => account === 'current')).toHaveLength(2);
            yield* advance(8);
            expect(requests.filter(account => account === 'current')).toHaveLength(2);
        }).pipe(Effect.provide(TestClockLayer))
    );

    it.effect('resumes an explicitly recovered account after the shared token finishes a competing backfill', () =>
        Effect.gen(function* () {
            yield* initialize;
            const resync = yield* ResyncService;
            const workload = yield* Workload;
            const requests: string[] = [];
            const history = {
                mode: SyncModeEnum.BACKWARD,
                backwardSyncFromAt: new Date(start),
                backwardSyncLimitAt: yesterday,
                forwardSyncedAt: new Date(start)
            };
            const broken = yield* createSync('broken', { ...history, errorCount: 3, status: SyncStatusEnum.FAILED });
            yield* createSync('history', history);
            mockStatements(requests, 4);
            yield* launch;
            expect(yield* fetchSyncById(broken.id)).toMatchObject({ status: SyncStatusEnum.FAILED, enabled: true, errorCount: 3 });
            yield* workload.runUser(resync.resync({ accountId: broken.accountId, sinceDays: 7 }));
            expect(yield* fetchSyncById(broken.id)).toMatchObject({ status: SyncStatusEnum.IDLE, forwardSyncedAt: null, errorCount: 0 });
            yield* advance(5);
            expect(requests).toEqual(['broken', 'broken', 'broken', 'broken', 'history', 'broken', 'history']);
            expect((yield* fetchSyncById(broken.id)).forwardSyncedAt).not.toBeNull();
        }).pipe(Effect.provide(TestClockLayer))
    );

    it.effect('resumes a forward-only manual resync interrupted inside a previous foreground cooldown', () =>
        Effect.gen(function* () {
            yield* initialize;
            const workload = yield* Workload;
            const service = yield* AppDataSyncService;
            const session = yield* BackgroundSyncSessionService;
            const repository = yield* SyncRepository;
            const resync = yield* ResyncService;
            const account = yield* createSync('manual', { forwardSyncedAt: new Date(start) });
            const requests: number[] = [];
            mockServer.use(
                http.get(statementEndpoint, ({ params }) => {
                    requests.push(Number(params['from']));

                    return HttpResponse.json([]);
                })
            );
            yield* launch;
            expect(yield* service.isWithinForegroundCooldown).toBe(true);
            yield* workload.runUser(resync.resync({ accountId: account.accountId, sinceDays: 90 }));
            yield* advance(1, 5_000);
            expect(requests).toHaveLength(1);
            expect(yield* repository.getAllPendingBackwardSyncs).toEqual([]);
            expect(yield* session.ensureActive(true)).toBe(false);
            yield* workload.interruptBackground;
            yield* advance(1, 10_000);
            const skip = yield* service.isWithinForegroundCooldown;
            if (!skip) {
                yield* launch;
            }
            yield* advance(5);
            expect({ skip, requests: requests.length }).toEqual({ skip: false, requests: 3 });
            expect((yield* fetchSyncById(account.id)).forwardSyncedAt).not.toBeNull();
        }).pipe(Effect.provide(TestClockLayer))
    );

    it.effect('publishes, detects, reschedules and closes periods only after the last payment', () =>
        Effect.gen(function* () {
            yield* initialize;
            const workload = yield* Workload;
            const budget = yield* BudgetPeriodCloseService;
            const siri = yield* SiriCatalogService;
            const recurring = yield* RecurringRefreshService;
            const reminder = yield* RecurringReminderService;
            const rows: string[] = [];
            const budgetId = yield* seedBudget;
            const funds = yield* BudgetSinkingFundRepository;
            const snapshots = yield* BudgetPeriodSnapshotRepository;
            const record = (job: string) =>
                Effect.gen(function* () {
                    rows.push(`${job}-${(yield* Effect.orDie(fetchPersistedMonobankTransactions)).length}`);
                });
            const close = budget.closeDuePeriods;
            vi.spyOn(siri, 'publish').mockImplementation(() => record('siri'));
            const { refresh } = recurring;
            vi.spyOn(recurring, 'refresh').mockImplementation(now => Effect.andThen(record('detect'), refresh(now)));
            vi.spyOn(reminder, 'reschedule').mockImplementation(() => record('reminder'));
            vi.spyOn(budget, 'closeDuePeriods').mockImplementation(now => Effect.andThen(record('close'), close(now)));
            yield* createSync('first');
            yield* createSync('second', { forwardSyncedAt: yesterday, forwardSyncFromAt: new Date(2026, 3, 9) });
            mockServer.use(
                http.get(statementEndpoint, ({ params }) =>
                    HttpResponse.json(
                        params['account'] === 'second'
                            ? [
                                  buildMonobank.transaction({
                                      id: 'payment',
                                      time: new Date(2026, 3, 15).getTime() / 1000,
                                      amount: -2500,
                                      hold: false
                                  })
                              ]
                            : []
                    )
                )
            );
            yield* launch;
            const service = yield* AppDataSyncService;
            yield* workload.run(service.closeDuePeriods);
            yield* advance(3);
            expect(yield* fetchPersistedMonobankTransactions).toHaveLength(1);
            const [rolled] = yield* funds.getByBudget(budgetId);
            const [snapshot] = yield* snapshots.findRecent(budgetId, 1);
            expect({ jobs: rows.sort(), funded: rolled.fundedAmount, covered: snapshot.otherFundCovered }).toEqual({
                jobs: ['close-1', 'detect-1', 'reminder-1', 'siri-1'],
                funded: 75 * PRECISION,
                covered: 25 * PRECISION
            });
        }).pipe(Effect.provide(TestClockLayer))
    );
});
