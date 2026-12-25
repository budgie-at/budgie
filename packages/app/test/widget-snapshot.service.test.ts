import { vi } from 'bun:test';

import {
    AccountBalanceEntityTable,
    InstrumentMarketDataJobEntityTable,
    MerchantEmbeddingEntityTable,
    SyncOutboxEntityTable,
    TransactionEntityTable
} from '@budgie/contracts';
import { beforeEach, describe, expect, it } from '@effect/vitest';
import { getTableName } from 'drizzle-orm';
import * as Effect from 'effect/Effect';
import * as FetchHttpClient from 'effect/http/FetchHttpClient';
import * as Layer from 'effect/Layer';
import * as Reactivity from 'effect/reactivity/Reactivity';
import * as TestClock from 'effect/testing/TestClock';

import { DatabaseChangeService } from '../src/@generic/drizzle/service/database-change.service';
import { Workload } from '../src/@generic/service/workload.service';
import { SiriCatalogService } from '../src/siri/service/siri-catalog.service';
import { WidgetSnapshotBuilderService } from '../src/widget/service/widget-snapshot-builder.service';
import { WidgetSnapshotService } from '../src/widget/service/widget-snapshot.service';

import { inertDbLayer } from './fixture/inert-db-layer';

const widgetSpies = vi.hoisted(() => {
    const listeners = new Set<(state: string) => void>();

    return {
        buildCount: 0,
        netWorthUpdates: 0,
        budgetUpdates: 0,
        quickAddUpdates: 0,
        listeners,
        triggerAppState: (nextState: string) => {
            listeners.forEach(listener => void listener(nextState));
        },
        appState: {
            currentState: 'active',
            addEventListener: (_event: string, listener: (state: string) => void) => {
                listeners.add(listener);

                return {
                    remove: () => void listeners.delete(listener)
                };
            }
        }
    };
});

vi.mock('react-native', () => ({ AppState: widgetSpies.appState, Platform: { OS: 'ios' } }));
vi.mock('../src/widget/widget/net-worth.widget', () => ({
    default: { updateSnapshot: () => void (widgetSpies.netWorthUpdates += 1) }
}));
vi.mock('../src/widget/widget/budget.widget', () => ({
    default: {
        updateTimeline: () => void (widgetSpies.budgetUpdates += 1),
        updateSnapshot: () => void (widgetSpies.budgetUpdates += 1)
    }
}));
vi.mock('../src/widget/widget/quick-add.widget', () => ({
    default: { updateSnapshot: () => void (widgetSpies.quickAddUpdates += 1) }
}));
vi.mock('../src/siri/service/siri-catalog.service', async () => ({
    SiriCatalogService: (await import('./fixture/mock-modules')).tagModule('WidgetTestSiri')
}));
vi.mock('../src/widget/service/widget-snapshot-builder.service', async () => ({
    WidgetSnapshotBuilderService: (await import('./fixture/mock-modules')).tagModule('WidgetTestBuilder')
}));

const widgetSnapshotTestLayer = Layer.effect(WidgetSnapshotService, WidgetSnapshotService.make).pipe(
    Layer.provideMerge(
        Layer.mergeAll(
            Workload.layer.pipe(Layer.provideMerge(Layer.mergeAll(inertDbLayer, FetchHttpClient.layer))),
            DatabaseChangeService.layer.pipe(Layer.provide(Reactivity.layer)),
            Layer.mock(SiriCatalogService)({
                mask: () => Effect.void,
                unlock: () => Effect.void
            }),
            Layer.mock(WidgetSnapshotBuilderService)({
                buildSnapshot: () =>
                    Effect.sync(() => {
                        widgetSpies.buildCount += 1;

                        return {
                            strings: {
                                netWorthTitle: 'Net worth',
                                thisMonth: 'This month',
                                categoriesTitle: 'Categories',
                                today: 'Today',
                                limit: 'Limit',
                                emptyBudgetTitle: 'Empty',
                                emptyBudgetSubtitle: 'Sub',
                                emptyBudgetAction: 'Action',
                                expense: 'Expense',
                                income: 'Income',
                                transfer: 'Transfer',
                                scan: 'Scan',
                                empty: 'Empty'
                            },
                            netWorth: null,
                            budget: null
                        };
                    })
            })
        )
    )
);

const startWidgetSnapshot = Effect.gen(function* () {
    const widgetSnapshotService = yield* WidgetSnapshotService;
    const databaseChangeService = yield* DatabaseChangeService;

    yield* widgetSnapshotService.start();
    yield* TestClock.adjust('11 seconds');
    expect(widgetSpies.buildCount).toBe(1);

    return databaseChangeService;
});

describe('WidgetSnapshotService', () => {
    beforeEach(() => {
        widgetSpies.buildCount = 0;
        widgetSpies.netWorthUpdates = 0;
        widgetSpies.budgetUpdates = 0;
        widgetSpies.quickAddUpdates = 0;
        widgetSpies.listeners.clear();
    });

    it.effect('ignores irrelevant table mutations and rebuilds only for financial snapshot tables', () =>
        Effect.gen(function* () {
            const databaseChangeService = yield* startWidgetSnapshot;

            yield* databaseChangeService.record({
                type: 'insert',
                tables: [
                    getTableName(InstrumentMarketDataJobEntityTable),
                    getTableName(SyncOutboxEntityTable),
                    getTableName(MerchantEmbeddingEntityTable)
                ]
            });
            yield* TestClock.adjust('100 millis');
            yield* TestClock.adjust('11 seconds');
            expect(widgetSpies.buildCount).toBe(1);

            yield* databaseChangeService.record({ type: 'update', tables: [getTableName(AccountBalanceEntityTable)] });
            yield* TestClock.adjust('100 millis');
            yield* TestClock.adjust('11 seconds');
            expect(widgetSpies.buildCount).toBe(2);

            yield* databaseChangeService.record({ type: 'insert', tables: [getTableName(TransactionEntityTable)] });
            yield* TestClock.adjust('100 millis');
            yield* TestClock.adjust('11 seconds');
            expect(widgetSpies.buildCount).toBe(3);
        }).pipe(Effect.provide(widgetSnapshotTestLayer))
    );

    it.effect('flushes a pending snapshot immediately on background transition and skips when nothing is pending', () =>
        Effect.gen(function* () {
            const databaseChangeService = yield* startWidgetSnapshot;

            widgetSpies.triggerAppState('background');
            yield* TestClock.adjust('100 millis');
            expect(widgetSpies.buildCount).toBe(1);

            yield* databaseChangeService.record({ type: 'insert', tables: [getTableName(TransactionEntityTable)] });
            yield* TestClock.adjust('100 millis');
            expect(widgetSpies.buildCount).toBe(1);

            widgetSpies.triggerAppState('active');
            yield* TestClock.adjust('100 millis');
            expect(widgetSpies.buildCount).toBe(1);

            widgetSpies.triggerAppState('background');
            yield* TestClock.adjust('100 millis');
            expect(widgetSpies.buildCount).toBe(2);

            yield* TestClock.adjust('11 seconds');
            expect(widgetSpies.buildCount).toBe(2);
        }).pipe(Effect.provide(widgetSnapshotTestLayer))
    );
});
