import { BudgetPeriodCloseService, BudgetRepository } from '@budgie/budget';
import { Db, ExternalSourceEnum, logAndContinue, TransactionEntityTable } from '@budgie/contracts';
import { AccountBalanceIncrementalService } from '@budgie/ledger';
import { RecurringRefreshService } from '@budgie/recurring';
import { BinanceSyncService, EnableBankingSyncService, MonobankSyncService, SyncWorkload } from '@budgie/sync';
import { getUnixTime } from 'date-fns/getUnixTime';
import { isSameDay } from 'date-fns/isSameDay';
import { and, desc, gt, ne } from 'drizzle-orm';
import * as Clock from 'effect/Clock';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Ref from 'effect/Ref';
import * as Stream from 'effect/Stream';

import { isDefined, isNumber } from '@rnw-community/shared';

import { Workload } from '../../@generic/service/workload.service';
import { ExchangeRateBackgroundService } from '../../exchange-rate/service/exchange-rate-background.service';
import { RecurringRefreshModeEnum } from '../../recurring/enum/recurring-refresh-mode.enum';
import { RecurringReminderService } from '../../recurring/service/recurring-reminder.service';
import { scheduleRecurringRefresh } from '../../recurring/utils/schedule-recurring-refresh.util';
import { SiriCatalogService } from '../../siri/service/siri-catalog.service';
import { WalletCaptureImportService } from '../../wallet-capture/service/wallet-capture-import.service';
import { WalletCaptureNativeService } from '../../wallet-capture/service/wallet-capture-native.service';
import { closeCoveredBudgetPeriods } from '../utils/close-covered-budget-periods.util';

export class AppDataSyncService extends Context.Service<AppDataSyncService>()('@budgie/app/AppDataSyncService', {
    make: Effect.gen(function* () {
        const workload = yield* Workload;
        const syncWorkload = yield* SyncWorkload;
        const budgetPeriodCloseService = yield* BudgetPeriodCloseService;
        const budgetRepository = yield* BudgetRepository;
        const recurringRefreshService = yield* RecurringRefreshService;
        const recurringReminderService = yield* RecurringReminderService;
        const accountBalanceIncrementalService = yield* AccountBalanceIncrementalService;
        const exchangeRateBackgroundService = yield* ExchangeRateBackgroundService;
        const monobankSyncService = yield* MonobankSyncService;
        const binanceSyncService = yield* BinanceSyncService;
        const enableBankingSyncService = yield* EnableBankingSyncService;
        const walletCaptureNativeService = yield* WalletCaptureNativeService;
        const walletCaptureImportService = yield* WalletCaptureImportService;
        const siriCatalogService = yield* SiriCatalogService;
        const foregroundSyncCooldownMs = 60_000;
        const lastCompletedSyncAt = yield* Ref.make<number | null>(null);

        const lastTransactionId = Db.query(db =>
            db.select({ id: TransactionEntityTable.id }).from(TransactionEntityTable).orderBy(desc(TransactionEntityTable.id)).limit(1)
        ).pipe(Effect.map(rows => rows.at(0)?.id ?? 0));
        const matchOtherImports = Effect.fnUntraced(function* (before: number) {
            const completion = yield* monobankSyncService.syncCompletion;
            if (!Effect.isEffect(completion)) {
                return;
            }
            const [latest] = yield* Db.query(db =>
                db
                    .select({ operatedAt: TransactionEntityTable.operatedAt })
                    .from(TransactionEntityTable)
                    .where(
                        and(gt(TransactionEntityTable.id, before), ne(TransactionEntityTable.externalSource, ExternalSourceEnum.MONOBANK))
                    )
                    .orderBy(desc(TransactionEntityTable.operatedAt))
                    .limit(1)
            );
            if (isDefined(latest)) {
                yield* syncWorkload.matchPendingPayments(true, getUnixTime(latest.operatedAt));
            }
        });
        const syncSources = Effect.fnUntraced(function* () {
            yield* logAndContinue(accountBalanceIncrementalService.updateAllBalances(false));
            yield* logAndContinue(walletCaptureImportService.drain());
            yield* logAndContinue(exchangeRateBackgroundService.sync);
            if (yield* workload.hasQueuedUserWork) {
                yield* monobankSyncService.requestSync();

                return false;
            }

            yield* logAndContinue(monobankSyncService.syncAvailable);
            if (yield* workload.hasQueuedUserWork) {
                return false;
            }

            yield* logAndContinue(binanceSyncService.sync());
            if (yield* workload.hasQueuedUserWork) {
                return false;
            }

            yield* logAndContinue(enableBankingSyncService.sync());

            return true;
        });

        const refreshReminders = (mode: RecurringRefreshModeEnum) =>
            logAndContinue(
                scheduleRecurringRefresh(mode).pipe(
                    Effect.provideService(Workload, workload),
                    Effect.provideService(RecurringRefreshService, recurringRefreshService),
                    Effect.provideService(RecurringReminderService, recurringReminderService)
                )
            );

        const afterMonobank = (key: string, onFailure: Effect.Effect<unknown, never, Db> = Effect.void) => {
            let requested: Effect.Effect<unknown, never, Db> | null = null;
            const runIfReady = Effect.gen(function* () {
                const completion = yield* monobankSyncService.syncCompletion;
                if (!Effect.isEffect(completion)) {
                    if (isDefined(requested)) {
                        yield* completion ? requested : onFailure;
                    }
                    requested = null;
                }

                return completion;
            });

            return Effect.fnUntraced(function* (action: Effect.Effect<unknown, never, Db>) {
                requested = action;
                const pending = yield* runIfReady;
                if (Effect.isEffect(pending)) {
                    yield* workload.scheduleBackground(
                        key,
                        Effect.gen(function* () {
                            let waiting: Effect.Effect<void> | boolean = pending;
                            while (Effect.isEffect(waiting)) {
                                yield* waiting;
                                waiting = yield* workload.run(runIfReady);
                            }
                        })
                    );
                }
            });
        };

        const refreshCatalogsAndReminders = Effect.fnUntraced(function* (mode: RecurringRefreshModeEnum, isComplete: boolean) {
            yield* logAndContinue(siriCatalogService.publish());
            yield* refreshReminders(mode);
            if (isComplete) {
                const completedAt = yield* Clock.currentTimeMillis;
                yield* Ref.set(lastCompletedSyncAt, completedAt);
            }
        });

        const scheduleRefresh = afterMonobank(
            'sync:catalogs-and-reminders',
            refreshCatalogsAndReminders(RecurringRefreshModeEnum.RECENT, false)
        );

        return {
            closeDuePeriods: afterMonobank('sync:period-close')(
                logAndContinue(closeCoveredBudgetPeriods(budgetRepository, monobankSyncService.isCaughtUp, budgetPeriodCloseService))
            ),
            isWithinForegroundCooldown: Effect.gen(function* () {
                const lastSyncAt = yield* Ref.get(lastCompletedSyncAt);

                if (!isDefined(lastSyncAt)) {
                    return false;
                }

                const completion = yield* monobankSyncService.syncCompletion;
                const now = yield* Clock.currentTimeMillis;

                return (
                    completion === true && now >= lastSyncAt && now - lastSyncAt < foregroundSyncCooldownMs && isSameDay(now, lastSyncAt)
                );
            }),
            sync: Effect.fn('AppDataSyncService.sync')(function* () {
                const before = yield* logAndContinue(lastTransactionId);
                const isComplete = yield* syncSources();
                if (isNumber(before)) {
                    yield* logAndContinue(matchOtherImports(before));
                }

                yield* scheduleRefresh(refreshCatalogsAndReminders(RecurringRefreshModeEnum.FULL, isComplete));

                return isComplete;
            }),
            drainWalletCapturesOnInvocation: Stream.runForEach(walletCaptureNativeService.captureInvocations, () =>
                logAndContinue(walletCaptureImportService.drain())
            )
        };
    })
}) {
    static readonly layer = Layer.effect(AppDataSyncService, AppDataSyncService.make).pipe(
        Layer.provide([
            Workload.layer,
            BudgetPeriodCloseService.layer,
            BudgetRepository.layer,
            AccountBalanceIncrementalService.layer,
            ExchangeRateBackgroundService.layer,
            MonobankSyncService.layer,
            BinanceSyncService.layer,
            EnableBankingSyncService.layer,
            WalletCaptureImportService.layer,
            WalletCaptureNativeService.layer,
            RecurringRefreshService.layer,
            RecurringReminderService.layer,
            SiriCatalogService.layer
        ])
    );
}
