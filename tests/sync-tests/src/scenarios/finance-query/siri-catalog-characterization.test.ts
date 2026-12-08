import { SiriCatalogKindEnum } from '@app/siri/enum/siri-catalog-kind.enum';
import { SiriCatalogService } from '@app/siri/service/siri-catalog.service';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import { FINANCE_NOW, freezeDateClock, seedFinanceSnapshotFixture, TestLayer } from '../../harness';
import { walletCaptureNativeStub } from '../../harness/wallet-capture';

const FIXTURE_CATEGORY_TITLES = ['Food', 'Transport'];
const FIXTURE_ACCOUNT_TITLES = ['Main card', 'Hryvnia wallet'];

const readCatalog = (kind: SiriCatalogKindEnum, titles: readonly string[]) =>
    walletCaptureNativeStub
        .getCatalog(kind)
        .filter(record => titles.includes(record.title))
        .map(({ title, metadata }) => ({ title, metadata }))
        .sort((first, second) => first.title.localeCompare(second.title));

const readSummary = () => walletCaptureNativeStub.getCatalog(SiriCatalogKindEnum.SUMMARY).map(({ id, metadata }) => ({ id, metadata }));

describe('Siri catalog output', () => {
    freezeDateClock(FINANCE_NOW);

    it.effect('publishes account answers', () =>
        Effect.gen(function* () {
            const siriCatalogService = yield* SiriCatalogService;
            yield* seedFinanceSnapshotFixture();

            yield* siriCatalogService.publish();

            expect(readCatalog(SiriCatalogKindEnum.ACCOUNT_ANSWER, FIXTURE_ACCOUNT_TITLES)).toMatchInlineSnapshot(`
              [
                {
                  "metadata": {
                    "AS_OF": "2026-06-15",
                    "BALANCE": "Your Hryvnia wallet balance is -₴500.00.",
                    "MONTH_KEY": "2026-06",
                  },
                  "title": "Hryvnia wallet",
                },
                {
                  "metadata": {
                    "AS_OF": "2026-06-15",
                    "BALANCE": "Your Main card balance is €5,580.00.",
                    "MONTH_KEY": "2026-06",
                  },
                  "title": "Main card",
                },
              ]
            `);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('publishes category answers for this and last month', () =>
        Effect.gen(function* () {
            const siriCatalogService = yield* SiriCatalogService;
            yield* seedFinanceSnapshotFixture();

            yield* siriCatalogService.publish();

            expect(readCatalog(SiriCatalogKindEnum.CATEGORY_ANSWER, FIXTURE_CATEGORY_TITLES)).toMatchInlineSnapshot(`
              [
                {
                  "metadata": {
                    "AS_OF": "2026-06-15",
                    "LAST_MONTH": "You spent €200.00 on Food last month.",
                    "MONTH_KEY": "2026-06",
                    "THIS_MONTH": "You spent €130.00 on Food this month.",
                  },
                  "title": "Food",
                },
                {
                  "metadata": {
                    "AS_OF": "2026-06-15",
                    "LAST_MONTH": "You spent €60.00 on Transport last month.",
                    "MONTH_KEY": "2026-06",
                    "THIS_MONTH": "You spent €40.00 on Transport this month.",
                  },
                  "title": "Transport",
                },
              ]
            `);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('publishes the summary with net worth, budget and upcoming charges', () =>
        Effect.gen(function* () {
            const siriCatalogService = yield* SiriCatalogService;
            yield* seedFinanceSnapshotFixture();

            yield* siriCatalogService.publish();

            expect(readSummary()).toMatchInlineSnapshot(`
              [
                {
                  "id": "summary",
                  "metadata": {
                    "AS_OF": "2026-06-15",
                    "BUDGET": "On track: €170.00 of €1,000.00 spent, €830.00 left.",
                    "LOCKED": "Unlock Budgie to see this.",
                    "MONTH_KEY": "2026-06",
                    "NET_WORTH": "Your net worth is €5,570.00.",
                    "REFRESH": "Open Budgie to refresh.",
                    "UNAVAILABLE": "This isn’t available in Budgie yet.",
                    "UPCOMING": "1 charge is due in the next 7 days, €12.00 in total: NETFLIX €12.00 on Thursday, June 18.",
                  },
                },
              ]
            `);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('publishes a summary without budget or upcoming answers on an empty database', () =>
        Effect.gen(function* () {
            const siriCatalogService = yield* SiriCatalogService;

            yield* siriCatalogService.publish();

            expect(readSummary()).toMatchInlineSnapshot(`
              [
                {
                  "id": "summary",
                  "metadata": {
                    "AS_OF": "2026-06-15",
                    "LOCKED": "Unlock Budgie to see this.",
                    "MONTH_KEY": "2026-06",
                    "REFRESH": "Open Budgie to refresh.",
                    "UNAVAILABLE": "This isn’t available in Budgie yet.",
                    "UPCOMING": "No recurring charges are due in the next 7 days.",
                  },
                },
              ]
            `);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('masks answers when the catalog is locked', () =>
        Effect.gen(function* () {
            const siriCatalogService = yield* SiriCatalogService;
            yield* seedFinanceSnapshotFixture();
            yield* siriCatalogService.publish();

            yield* siriCatalogService.mask();

            expect(readCatalog(SiriCatalogKindEnum.CATEGORY_ANSWER, FIXTURE_CATEGORY_TITLES)).toMatchInlineSnapshot(`
              [
                {
                  "metadata": {
                    "AS_OF": "2026-06-15",
                    "IS_LOCKED": "true",
                    "MONTH_KEY": "2026-06",
                  },
                  "title": "Food",
                },
                {
                  "metadata": {
                    "AS_OF": "2026-06-15",
                    "IS_LOCKED": "true",
                    "MONTH_KEY": "2026-06",
                  },
                  "title": "Transport",
                },
              ]
            `);
        }).pipe(Effect.provide(TestLayer))
    );
});
