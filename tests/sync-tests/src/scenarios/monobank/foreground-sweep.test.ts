import { RecurringReminderService } from '@app/recurring/service/recurring-reminder.service';
import { SiriCatalogService } from '@app/siri/service/siri-catalog.service';
import { AppDataSyncService } from '@app/sync/service/app-data-sync.service';
import { BackgroundSyncSessionService } from '@app/sync/service/background-sync-session.service';
import { BudgetPeriodCloseService, BudgetService, BudgetSinkingFundRepository, BudgetPeriodSnapshotRepository } from '@budgie/budget';
import {
    AccountTypeEnum,
    BudgetPeriodEnum,
    MccCategoryEntityTable,
    PRECISION,
    ExternalSourceEnum,
    SyncModeEnum,
    SyncRepository,
    SyncStatusEnum
} from '@budgie/contracts';
import { RecurringRefreshService } from '@budgie/recurring';
import { MONOBANK_RATE_LIMIT_MS, ResyncService } from '@budgie/sync';
import { afterEach, describe, expect, it, vi } from '@effect/vitest';
import { eq } from 'drizzle-orm';
import * as Effect from 'effect/Effect';
import * as Fiber from 'effect/Fiber';
import * as TestClock from 'effect/testing/TestClock';
import { HttpResponse, http } from 'msw';

import { buildMonobank, fetchPersistedMonobankTransactions, fetchSyncById, seed, testDb, TestClockLayer, Workload } from '../../harness';
import { mockServer } from '../../harness/scenario/mock-server';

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
            mockServer.use(
                http.get(statementEndpoint, ({ params }) => {
                    requests.push(String(params['account']));

                    return HttpResponse.json([]);
                })
            );
            expect(yield* launch).toBe(true);
            yield* advance(1, 5_000);
            expect(yield* launch).toBe(true);
            expect(requests).toEqual(accounts.slice(0, 2));
            yield* advance(7);
            expect(requests).toEqual(accounts);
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
            mockServer.use(
                http.get(statementEndpoint, ({ params }) => {
                    requests.push(String(params['account']));

                    return requests.length <= 4 ? new HttpResponse(null, { status: 503 }) : HttpResponse.json([]);
                })
            );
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
