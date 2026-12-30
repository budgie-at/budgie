import { beforeEach, vi } from 'bun:test';

import {
    AccountRepository,
    CategoryRepository,
    InstrumentMarketDataJobEntityTable,
    PRECISION,
    SettingsRepository,
    TransactionEntityTable
} from '@budgie/contracts';
import { describe, expect, it } from '@effect/vitest';
import { getTableName } from 'drizzle-orm';
import * as Deferred from 'effect/Deferred';
import * as Effect from 'effect/Effect';
import * as Fiber from 'effect/Fiber';
import * as Layer from 'effect/Layer';
import * as Reactivity from 'effect/reactivity/Reactivity';
import * as TestClock from 'effect/testing/TestClock';

import { DatabaseChangeService } from '../src/@generic/drizzle/service/database-change.service';
import { BalanceQueryService } from '../src/finance-query/service/balance-query.service';
import { BudgetStatusQueryService } from '../src/finance-query/service/budget-status-query.service';
import { RecurringQueryService } from '../src/finance-query/service/recurring-query.service';
import { SpendingQueryService } from '../src/finance-query/service/spending-query.service';
import { SiriCatalogKindEnum } from '../src/siri/enum/siri-catalog-kind.enum';
import { SiriCatalogService } from '../src/siri/service/siri-catalog.service';

import { buildAccount } from './fixture/build-account';
import { inertDbLayer } from './fixture/inert-db-layer';

const siriState = vi.hoisted(() => {
    const publishedKinds: SiriCatalogKindEnum[] = [];
    const storedCatalogs = new Map<SiriCatalogKindEnum, ReadonlyArray<{ readonly id: string; readonly title: string }>>();
    const platform: { OS: 'ios' | 'android' } = { OS: 'ios' };
    const state = { netWorth: 0 };

    return { publishedKinds, storedCatalogs, platform, state };
});

let publishGate: Effect.Effect<void> = Effect.void;

vi.mock('@lingui/core/macro', () => ({
    msg: (message: unknown, ...values: unknown[]) =>
        Array.isArray(message)
            ? message.reduce<string>((acc, part, index) => `${acc}${String(part)}${index < values.length ? String(values[index]) : ''}`, '')
            : message,
    plural: (_value: number, options: { readonly other: string }) => options.other
}));
vi.mock('react-native', () => ({ Platform: siriState.platform }));
vi.mock('expo-app-intents', () => ({
    setEntityCatalogAsync: (kind: SiriCatalogKindEnum, records: ReadonlyArray<{ readonly id: string; readonly title: string }>) => {
        siriState.publishedKinds.push(kind);
        siriState.storedCatalogs.set(kind, records);

        return Promise.resolve();
    },
    getEntityCatalogAsync: (kind: SiriCatalogKindEnum) => Promise.resolve([...(siriState.storedCatalogs.get(kind) ?? [])])
}));
vi.mock('../src/i18n/utils/i18n.util', async () => {
    const EffectModule = await import('effect/Effect');

    return { i18nLoadLanguageMessages: () => EffectModule.succeed({}) };
});
vi.mock('../src/finance-query/service/spending-query.service', async () => ({
    SpendingQueryService: (await import('./fixture/mock-modules')).tagModule('SiriTestSpending')
}));
vi.mock('../src/finance-query/service/balance-query.service', async () => ({
    BalanceQueryService: (await import('./fixture/mock-modules')).tagModule('SiriTestBalance')
}));
vi.mock('../src/finance-query/service/budget-status-query.service', async () => ({
    BudgetStatusQueryService: (await import('./fixture/mock-modules')).tagModule('SiriTestBudget')
}));
vi.mock('../src/finance-query/service/recurring-query.service', async () => ({
    RecurringQueryService: (await import('./fixture/mock-modules')).tagModule('SiriTestRecurring')
}));

const publishInitial = Effect.gen(function* () {
    const siriCatalogService = yield* SiriCatalogService;

    yield* siriCatalogService.publish();
    const callsPerPublish = siriState.publishedKinds.length;
    expect(callsPerPublish).toBeGreaterThan(0);

    return callsPerPublish;
});

const recordTransactionChange = (type: 'insert' | 'update' = 'insert') =>
    Effect.flatMap(DatabaseChangeService, databaseChangeService =>
        databaseChangeService.record({ type, tables: [getTableName(TransactionEntityTable)] })
    );

const makeSiriTestLayer = (changesLayer: Layer.Layer<DatabaseChangeService>) =>
    Layer.effect(SiriCatalogService, SiriCatalogService.make).pipe(
        Layer.provideMerge(
            Layer.mergeAll(
                inertDbLayer,
                changesLayer,
                Layer.mock(SettingsRepository)({ findSettings: Effect.undefined }),
                Layer.mock(AccountRepository)({
                    findOwnActiveAccounts: Effect.suspend(() => publishGate).pipe(Effect.as([buildAccount()])),
                    getAllActiveAccounts: Effect.succeed([buildAccount()])
                }),
                Layer.mock(CategoryRepository)({ findAllNonSystemLocalized: () => Effect.succeed([]) }),
                Layer.mock(SpendingQueryService)({ byCategory: () => Effect.succeed([]) }),
                Layer.mock(BalanceQueryService)({
                    accounts: () => Effect.succeed([]),
                    netWorth: () => Effect.sync(() => siriState.state.netWorth)
                }),
                Layer.mock(BudgetStatusQueryService)({ main: () => Effect.succeed(null) }),
                Layer.mock(RecurringQueryService)({ upcoming: () => Effect.succeed([]) })
            )
        )
    );

const siriTestLayer = makeSiriTestLayer(DatabaseChangeService.layer.pipe(Layer.provide(Reactivity.layer)));

describe('SiriCatalogService publish dirty-tracking and cooldown', () => {
    beforeEach(() => {
        siriState.platform.OS = 'ios';
        siriState.publishedKinds.splice(0);
        siriState.storedCatalogs.clear();
        siriState.state.netWorth = 0;
        publishGate = Effect.void;
    });

    it.effect('does not subscribe to database changes during make or on Android start, and subscribes idempotently on iOS start', () =>
        Effect.gen(function* () {
            const StreamModule = yield* Effect.promise(() => import('effect/Stream'));
            let subscriptionCount = 0;
            const countedChangesLayer = Layer.mock(DatabaseChangeService)({
                changes: StreamModule.unwrap(
                    Effect.sync(() => {
                        subscriptionCount += 1;

                        return StreamModule.empty;
                    })
                ),
                record: () => Effect.void
            });
            const countedSiriLayer = makeSiriTestLayer(countedChangesLayer);

            siriState.platform.OS = 'android';
            yield* Effect.gen(function* () {
                const siriCatalogService = yield* SiriCatalogService;

                expect(subscriptionCount).toBe(0);
                yield* siriCatalogService.start();
                yield* Effect.yieldNow;
                expect(subscriptionCount).toBe(0);
            }).pipe(Effect.provide(countedSiriLayer));

            siriState.platform.OS = 'ios';
            yield* Effect.gen(function* () {
                const siriCatalogService = yield* SiriCatalogService;

                expect(subscriptionCount).toBe(0);
                yield* siriCatalogService.start();
                yield* siriCatalogService.start();
                yield* Effect.yieldNow;
                expect(subscriptionCount).toBe(1);
            }).pipe(Effect.provide(countedSiriLayer));
        })
    );

    it.effect('publishes when dirty outside cooldown, skips clean or throttled calls, and bypasses cooldown on unlock', () =>
        Effect.gen(function* () {
            const siriCatalogService = yield* SiriCatalogService;
            const databaseChangeService = yield* DatabaseChangeService;

            const callsAfterInitialPublish = yield* publishInitial;

            yield* TestClock.adjust('40 seconds');
            yield* siriCatalogService.publish();
            expect(siriState.publishedKinds.length).toBe(callsAfterInitialPublish);

            yield* databaseChangeService.record({ type: 'insert', tables: [getTableName(InstrumentMarketDataJobEntityTable)] });
            yield* TestClock.adjust('100 millis');
            yield* siriCatalogService.publish();
            expect(siriState.publishedKinds.length).toBe(callsAfterInitialPublish);

            yield* recordTransactionChange();
            siriState.state.netWorth = 100 * PRECISION;
            yield* TestClock.adjust('100 millis');
            yield* siriCatalogService.publish();
            expect(siriState.publishedKinds.length).toBe(callsAfterInitialPublish * 2);

            yield* recordTransactionChange('update');
            siriState.state.netWorth = 200 * PRECISION;
            yield* TestClock.adjust('10 seconds');
            yield* siriCatalogService.publish();
            expect(siriState.publishedKinds.length).toBe(callsAfterInitialPublish * 2);

            yield* TestClock.adjust('25 seconds');
            yield* siriCatalogService.publish();
            expect(siriState.publishedKinds.length).toBe(callsAfterInitialPublish * 3);

            yield* siriCatalogService.mask();
            const callsAfterMask = siriState.publishedKinds.length;
            expect(callsAfterMask).toBeGreaterThan(callsAfterInitialPublish * 3);

            yield* siriCatalogService.unlock();
            expect(siriState.publishedKinds.length).toBe(callsAfterMask + callsAfterInitialPublish);
        }).pipe(Effect.provide(siriTestLayer))
    );

    it.effect('skips native entity catalog IPC when catalog content is unchanged and republishes after clear or change', () =>
        Effect.gen(function* () {
            const siriCatalogService = yield* SiriCatalogService;
            const callsPerPublish = yield* publishInitial;

            yield* recordTransactionChange();
            yield* TestClock.adjust('35 seconds');
            yield* siriCatalogService.publish();
            expect(siriState.publishedKinds.length).toBe(callsPerPublish);

            yield* siriCatalogService.clear();
            const callsAfterClear = siriState.publishedKinds.length;
            expect(callsAfterClear).toBe(callsPerPublish * 2);

            yield* TestClock.adjust('35 seconds');
            yield* siriCatalogService.publish();
            expect(siriState.publishedKinds.length).toBe(callsAfterClear + callsPerPublish);
        }).pipe(Effect.provide(siriTestLayer))
    );

    it.effect('publishes on calendar day rollover even when clean and within cooldown', () =>
        Effect.gen(function* () {
            const siriCatalogService = yield* SiriCatalogService;

            yield* TestClock.setTime(new Date(2026, 0, 15, 23, 59, 55).getTime());
            const callsPerPublish = yield* publishInitial;

            yield* TestClock.adjust('10 seconds');
            yield* siriCatalogService.publish();
            expect(siriState.publishedKinds.length).toBe(callsPerPublish * 2);

            yield* TestClock.adjust('10 seconds');
            yield* siriCatalogService.publish();
            expect(siriState.publishedKinds.length).toBe(callsPerPublish * 2);
        }).pipe(Effect.provide(siriTestLayer))
    );

    it.effect('does not lose a database change that arrives while publish is in flight', () =>
        Effect.gen(function* () {
            const siriCatalogService = yield* SiriCatalogService;
            const callsPerPublish = yield* publishInitial;

            yield* TestClock.adjust('35 seconds');
            yield* recordTransactionChange();
            yield* TestClock.adjust('100 millis');

            const publishStarted = yield* Deferred.make<void>();
            const releasePublish = yield* Deferred.make<void>();
            publishGate = Deferred.succeed(publishStarted, undefined).pipe(Effect.andThen(Deferred.await(releasePublish)));

            const publishFiber = yield* Effect.forkChild(siriCatalogService.publish());
            yield* Deferred.await(publishStarted);
            publishGate = Effect.void;

            yield* recordTransactionChange();
            siriState.state.netWorth = 200 * PRECISION;
            yield* TestClock.adjust('100 millis');

            yield* Deferred.succeed(releasePublish, undefined);
            yield* Fiber.join(publishFiber);
            expect(siriState.publishedKinds.length).toBe(callsPerPublish * 2);

            siriState.state.netWorth = 300 * PRECISION;
            yield* TestClock.adjust('35 seconds');
            yield* siriCatalogService.publish();
            expect(siriState.publishedKinds.length).toBe(callsPerPublish * 3);
        }).pipe(Effect.provide(siriTestLayer))
    );

    it.effect('starts monitoring on iOS unlock before recording published version', () =>
        Effect.gen(function* () {
            const siriCatalogService = yield* SiriCatalogService;

            yield* siriCatalogService.unlock();
            const callsPerPublish = siriState.publishedKinds.length;
            expect(callsPerPublish).toBeGreaterThan(0);

            yield* recordTransactionChange();
            siriState.state.netWorth = 100 * PRECISION;
            yield* TestClock.adjust('35 seconds');
            yield* siriCatalogService.publish();
            expect(siriState.publishedKinds.length).toBe(callsPerPublish * 2);
        }).pipe(Effect.provide(siriTestLayer))
    );
});
