import {
    AccountRepository,
    CategoryRepository,
    InstrumentMarketDataJobEntityTable,
    SettingsRepository,
    TransactionEntityTable
} from '@budgie/contracts';
import { describe, expect, it } from '@effect/vitest';
import { getTableName } from 'drizzle-orm';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Reactivity from 'effect/reactivity/Reactivity';
import * as TestClock from 'effect/testing/TestClock';
import { vi } from 'vitest';

import { DatabaseChangeService } from '../src/@generic/drizzle/service/database-change.service';
import { BalanceQueryService } from '../src/finance-query/service/balance-query.service';
import { BudgetStatusQueryService } from '../src/finance-query/service/budget-status-query.service';
import { RecurringQueryService } from '../src/finance-query/service/recurring-query.service';
import { SpendingQueryService } from '../src/finance-query/service/spending-query.service';
import { SiriCatalogKindEnum } from '../src/siri/enum/siri-catalog-kind.enum';
import { SiriCatalogService } from '../src/siri/service/siri-catalog.service';

import { inertDbLayer } from './fixture/inert-db-layer';

const siriState = vi.hoisted(() => ({
    catalogCalls: [] as SiriCatalogKindEnum[],
    storedCatalogs: new Map<SiriCatalogKindEnum, ReadonlyArray<{ readonly id: string; readonly title: string }>>()
}));

vi.mock('@lingui/core/macro', () => ({
    msg: (message: unknown) => message,
    plural: (_value: number, options: { readonly other: string }) => options.other
}));
vi.mock('react-native', () => ({ Platform: { OS: 'ios' } }));
vi.mock('expo-app-intents', () => ({
    setEntityCatalogAsync: (kind: SiriCatalogKindEnum, records: ReadonlyArray<{ readonly id: string; readonly title: string }>) => {
        siriState.catalogCalls.push(kind);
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

const siriTestLayer = Layer.effect(SiriCatalogService, SiriCatalogService.make).pipe(
    Layer.provideMerge(
        Layer.mergeAll(
            inertDbLayer,
            DatabaseChangeService.layer.pipe(Layer.provide(Reactivity.layer)),
            Layer.mock(SettingsRepository)({ findSettings: Effect.undefined }),
            Layer.mock(AccountRepository)({ getAllActiveAccounts: Effect.succeed([]) }),
            Layer.mock(CategoryRepository)({ findAllNonSystemLocalized: () => Effect.succeed([]) }),
            Layer.mock(SpendingQueryService)({ byCategory: () => Effect.succeed([]) }),
            Layer.mock(BalanceQueryService)({ accounts: () => Effect.succeed([]), netWorth: () => Effect.succeed(0) }),
            Layer.mock(BudgetStatusQueryService)({ main: () => Effect.succeed(null) }),
            Layer.mock(RecurringQueryService)({ upcoming: () => Effect.succeed([]) })
        )
    )
);

describe('SiriCatalogService publish dirty-tracking and cooldown', () => {
    it.effect('publishes when dirty outside cooldown, skips clean or throttled calls, and bypasses cooldown on unlock', () =>
        Effect.gen(function* () {
            siriState.catalogCalls.splice(0);
            siriState.storedCatalogs.clear();
            const siriCatalogService = yield* SiriCatalogService;
            const databaseChangeService = yield* DatabaseChangeService;

            yield* siriCatalogService.publish();
            const callsAfterInitialPublish = siriState.catalogCalls.length;
            expect(callsAfterInitialPublish).toBeGreaterThan(0);

            yield* TestClock.adjust('40 seconds');
            yield* siriCatalogService.publish();
            expect(siriState.catalogCalls.length).toBe(callsAfterInitialPublish);

            yield* databaseChangeService.record({ type: 'insert', tables: [getTableName(InstrumentMarketDataJobEntityTable)] });
            yield* TestClock.adjust('100 millis');
            yield* siriCatalogService.publish();
            expect(siriState.catalogCalls.length).toBe(callsAfterInitialPublish);

            yield* databaseChangeService.record({ type: 'insert', tables: [getTableName(TransactionEntityTable)] });
            yield* TestClock.adjust('100 millis');
            yield* siriCatalogService.publish();
            expect(siriState.catalogCalls.length).toBe(callsAfterInitialPublish * 2);

            yield* databaseChangeService.record({ type: 'update', tables: [getTableName(TransactionEntityTable)] });
            yield* TestClock.adjust('10 seconds');
            yield* siriCatalogService.publish();
            expect(siriState.catalogCalls.length).toBe(callsAfterInitialPublish * 2);

            yield* TestClock.adjust('25 seconds');
            yield* siriCatalogService.publish();
            expect(siriState.catalogCalls.length).toBe(callsAfterInitialPublish * 3);

            yield* siriCatalogService.mask();
            const callsAfterMask = siriState.catalogCalls.length;
            expect(callsAfterMask).toBeGreaterThan(callsAfterInitialPublish * 3);

            yield* siriCatalogService.unlock();
            expect(siriState.catalogCalls.length).toBe(callsAfterMask + callsAfterInitialPublish);
        }).pipe(Effect.provide(siriTestLayer))
    );
});
