import { logAndContinue } from '@budgie/contracts';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as FiberSet from 'effect/FiberSet';
import * as Layer from 'effect/Layer';
import * as Ref from 'effect/Ref';
import * as Semaphore from 'effect/Semaphore';
import * as Stream from 'effect/Stream';
import { Platform } from 'react-native';

import { isDefined } from '@rnw-community/shared';

import { appStateChanges } from '../../@generic/constant/app-state-changes.constant';
import { FINANCIAL_SNAPSHOT_TABLES } from '../../@generic/drizzle/constant/financial-snapshot-tables.constant';
import { DatabaseChangeService } from '../../@generic/drizzle/service/database-change.service';
import { Workload } from '../../@generic/service/workload.service';
import { encodeJson } from '../../@generic/utils/encode-json.util';
import { SiriCatalogService } from '../../siri/service/siri-catalog.service';

import { WidgetSnapshotBuilderService } from './widget-snapshot-builder.service';

import type { WidgetBudgetSnapshotInterface } from '../interface/widget-budget-snapshot.interface';
import type { WidgetLinksInterface } from '../interface/widget-links.interface';
import type { WidgetNetWorthSnapshotInterface } from '../interface/widget-net-worth-snapshot.interface';
import type { WidgetSnapshotInterface } from '../interface/widget-snapshot.interface';

export class WidgetSnapshotService extends Context.Service<WidgetSnapshotService>()('@budgie/app/WidgetSnapshotService', {
    make: Effect.gen(function* () {
        const workload = yield* Workload;
        const databaseChangeService = yield* DatabaseChangeService;
        const widgetSnapshotBuilderService = yield* WidgetSnapshotBuilderService;
        const siriCatalogService = yield* SiriCatalogService;
        const publishDebounceMs = 10_000;
        const publishKey = 'widget-snapshot-publish';
        const budgetUrl = 'budgie://budget';
        const createBudgetUrl = 'budgie://budget/create';
        const links: WidgetLinksInterface = {
            expenseUrl: 'budgie://create-transaction/expense',
            incomeUrl: 'budgie://create-transaction/income',
            transferUrl: 'budgie://create-transaction/transfer',
            scanUrl: 'budgie://scan-receipt',
            homeUrl: 'budgie://'
        };
        const emptyNetWorth: WidgetNetWorthSnapshotInterface = {
            formattedTotal: '',
            formattedDelta: '',
            deltaColor: 'secondary',
            accountTypes: [],
            runway: { isPositive: true, label: '' }
        };
        const emptyBudget: WidgetBudgetSnapshotInterface = {
            formattedAmount: '',
            caption: '',
            formattedPerDay: '',
            formattedDaysLeft: '',
            formattedSpent: '',
            statusLabel: '',
            tone: 'positive',
            isOverLimit: false,
            isMasked: false,
            spentRatio: 0,
            elapsedRatio: 0,
            reservedRatio: 0,
            limitRatio: null,
            categories: [],
            formattedHiddenCategories: '',
            formattedPeriod: '',
            formattedReserved: '',
            accessibilitySummary: '',
            accessibilityDetail: '',
            stats: []
        };
        const writeSemaphore = yield* Semaphore.make(1);
        const isLocked = yield* Ref.make(false);
        const hasPendingPublish = yield* Ref.make(false);
        const publishedSnapshotKey = yield* Ref.make('');
        const forkFiberSet = yield* FiberSet.make();
        const runFork = yield* FiberSet.runtime(forkFiberSet)();

        const loadWidgets = Effect.fnUntraced(function* () {
            const [netWorthModule, budgetModule, quickAddModule] = yield* Effect.all(
                [
                    Effect.promise(() => import('../widget/net-worth.widget')),
                    Effect.promise(() => import('../widget/budget.widget')),
                    Effect.promise(() => import('../widget/quick-add.widget'))
                ],
                { concurrency: 'unbounded' }
            );

            return {
                netWorth: netWorthModule.default,
                budget: budgetModule.default,
                quickAdd: quickAddModule.default
            };
        });
        let loadedWidgets: Effect.Success<ReturnType<typeof loadWidgets>> | null = null;

        const pushToWidgets = Effect.fnUntraced(function* (snapshot: WidgetSnapshotInterface) {
            if (Platform.OS !== 'ios') {
                return;
            }

            if (!isDefined(loadedWidgets)) {
                loadedWidgets = yield* loadWidgets();
            }

            loadedWidgets.netWorth.updateSnapshot({
                isEmpty: !isDefined(snapshot.netWorth),
                netWorth: snapshot.netWorth ?? emptyNetWorth,
                strings: snapshot.strings,
                homeUrl: links.homeUrl
            });

            if (isDefined(snapshot.budget)) {
                loadedWidgets.budget.updateTimeline(
                    snapshot.budget.map(entry => ({
                        date: entry.date,
                        props: { isEmpty: false, budget: entry.budget, strings: snapshot.strings, budgetUrl, createBudgetUrl }
                    }))
                );
            } else {
                loadedWidgets.budget.updateSnapshot({
                    isEmpty: true,
                    budget: emptyBudget,
                    strings: snapshot.strings,
                    budgetUrl,
                    createBudgetUrl
                });
            }

            loadedWidgets.quickAdd.updateSnapshot({ strings: snapshot.strings, links });
        });

        const write = Effect.fn('WidgetSnapshotService.write')(function* (isMaskForced: boolean) {
            const snapshot = yield* widgetSnapshotBuilderService.buildSnapshot(isMaskForced);
            const snapshotKey = yield* encodeJson(snapshot);

            if (snapshotKey === (yield* Ref.get(publishedSnapshotKey))) {
                return false;
            }

            yield* pushToWidgets(snapshot);
            yield* Ref.set(publishedSnapshotKey, snapshotKey);

            return true;
        });

        const writeIfUnlocked = Effect.fn('WidgetSnapshotService.writeIfUnlocked')(function* () {
            yield* Ref.set(hasPendingPublish, false);

            return !(yield* Ref.get(isLocked)) && (yield* write(false));
        });

        const publish = Effect.fn('WidgetSnapshotService.publish')(function* () {
            return yield* writeSemaphore.withPermits(1)(writeIfUnlocked());
        });

        const debouncePublish = Effect.fn('WidgetSnapshotService.debouncePublish')(function* () {
            yield* Ref.set(hasPendingPublish, true);
            yield* workload.schedule(publishKey, Effect.andThen(Effect.sleep(publishDebounceMs), publish()).pipe(Effect.ignore), {
                replace: true
            });
        });

        const flushPendingPublish = Effect.fn('WidgetSnapshotService.flushPendingPublish')(function* () {
            if (!(yield* Ref.get(hasPendingPublish))) {
                return;
            }

            yield* workload.cancelScheduled(publishKey);
            yield* workload.schedule(publishKey, publish().pipe(Effect.ignore), { replace: true });
        });

        return {
            publish,
            mask: Effect.fn('WidgetSnapshotService.mask')(function* () {
                yield* Ref.set(isLocked, true);
                yield* Ref.set(hasPendingPublish, false);
                yield* workload.cancelScheduled(publishKey);
                yield* Effect.all(
                    [siriCatalogService.mask().pipe(logAndContinue, Effect.uninterruptible), writeSemaphore.withPermits(1)(write(true))],
                    {
                        concurrency: 'unbounded',
                        discard: true
                    }
                );
            }),
            start: Effect.fn('WidgetSnapshotService.start')(function* () {
                if (Platform.OS !== 'ios') {
                    return;
                }

                runFork(
                    databaseChangeService.changes.pipe(
                        Stream.filter(changedTables => changedTables.some(table => FINANCIAL_SNAPSHOT_TABLES.has(table))),
                        Stream.runForEach(() => debouncePublish())
                    )
                );
                runFork(
                    appStateChanges.pipe(
                        Stream.filter(nextState => nextState !== 'active'),
                        Stream.runForEach(() => flushPendingPublish())
                    )
                );
                yield* debouncePublish();
            }),
            unlock: (): void => {
                runFork(
                    Ref.set(isLocked, false).pipe(
                        Effect.andThen(workload.run(logAndContinue(siriCatalogService.unlock()))),
                        Effect.andThen(debouncePublish())
                    )
                );
            }
        };
    })
}) {
    static readonly layer = Layer.effect(WidgetSnapshotService, WidgetSnapshotService.make).pipe(
        Layer.provide([Workload.layer, DatabaseChangeService.layer, WidgetSnapshotBuilderService.layer, SiriCatalogService.layer])
    );
}
