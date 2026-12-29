import {
    AccountRepository,
    Db,
    TransactionEntryRepository,
    TransactionEntryTypeEnum,
    TransactionRepository,
    TransactionTypeEnum,
    convertToMicroUnits,
    deriveSyncId
} from '@budgie/contracts';
import { ExchangeRatesService, WealthSeriesService, expectSplitAdjustments } from '@budgie/market';
import * as Context from 'effect/Context';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { isDefined, isNotEmptyArray, isPositiveNumber } from '@rnw-community/shared';

import { AccountBalanceIncrementalService } from './account-balance-incremental.service';

import type { SplitAdjustmentPlanInterface } from '../interface/split-adjustment-plan.interface';
import type { TransactionWithEntriesEntityInterface } from '@budgie/contracts';
import type { AccountSplitMovementInterface } from '@budgie/market';

export class SplitAdjustmentService extends Context.Service<SplitAdjustmentService>()('@budgie/ledger/SplitAdjustmentService', {
    make: Effect.gen(function* () {
        const accountRepository = yield* AccountRepository;
        const exchangeRatesService = yield* ExchangeRatesService;
        const wealthSeriesService = yield* WealthSeriesService;
        const transactionRepository = yield* TransactionRepository;
        const transactionEntryRepository = yield* TransactionEntryRepository;
        const accountBalanceIncrementalService = yield* AccountBalanceIncrementalService;
        const splitAdjustmentNamespace = 'f8d6ef00-89d4-42c5-8305-f1903d13509b';

        const createEntry = (plan: SplitAdjustmentPlanInterface, transactionId: number, baseInstrumentId: number) =>
            transactionEntryRepository.create({
                syncId: plan.entrySyncId,
                syncZone: plan.syncZone,
                accountId: plan.accountId,
                transactionId,
                categoryId: null,
                mccCategoryId: null,
                amount: Math.abs(plan.amount),
                type: isPositiveNumber(plan.amount) ? TransactionEntryTypeEnum.DEBIT : TransactionEntryTypeEnum.CREDIT,
                exchangeRate: 1,
                baseInstrumentId,
                baseExchangeRate: 0,
                baseAmount: 0
            });

        const write = Effect.fnUntraced(function* (
            plan: SplitAdjustmentPlanInterface,
            stored: TransactionWithEntriesEntityInterface | undefined,
            baseInstrumentId: number
        ) {
            const isIncome = isPositiveNumber(plan.amount);
            const amount = Math.abs(plan.amount);
            const type = isIncome ? TransactionEntryTypeEnum.DEBIT : TransactionEntryTypeEnum.CREDIT;
            const accounts = { fromAccountId: isIncome ? null : plan.accountId, toAccountId: isIncome ? plan.accountId : null };

            if (!isDefined(stored)) {
                if (amount === 0) {
                    return false;
                }

                const transaction = yield* transactionRepository.create({
                    ...accounts,
                    syncId: plan.syncId,
                    syncZone: plan.syncZone,
                    type: TransactionTypeEnum.ADJUSTMENT,
                    title: '',
                    comment: '',
                    externalId: null,
                    externalSource: null,
                    operatedAt: DateTime.toDateUtc(DateTime.makeUnsafe(plan.day)),
                    exchangeRate: 1,
                    updatedBy: null
                });

                yield* createEntry(plan, transaction.id, baseInstrumentId);

                return true;
            }

            const isLive = !isDefined(stored.deletedAt);

            if (amount === 0) {
                if (isLive) {
                    yield* transactionRepository.archiveByIds([stored.id]);
                }

                return isLive;
            }

            const entry = stored.entries.find(storedEntry => storedEntry.syncId === plan.entrySyncId);
            const extraIds = stored.entries
                .filter(storedEntry => storedEntry.syncId !== plan.entrySyncId && !isDefined(storedEntry.deletedAt))
                .map(storedEntry => storedEntry.id);
            const operatedAt = DateTime.toDateUtc(DateTime.makeUnsafe(plan.day));
            const isHeaderCurrent = stored.toAccountId === accounts.toAccountId && stored.operatedAt.getTime() === operatedAt.getTime();
            const isEntryLive = isDefined(entry) && !isDefined(entry.deletedAt);
            const isEntryCurrent = isDefined(entry) && entry.amount === amount && entry.type === type;

            if (!isLive) {
                yield* transactionRepository.restoreByIds([stored.id]);
            }

            if (!isHeaderCurrent) {
                yield* transactionRepository.updateById(stored.id, { ...accounts, operatedAt });
            }

            if (!isDefined(entry)) {
                yield* createEntry(plan, stored.id, baseInstrumentId);
            } else if (!isEntryLive) {
                yield* transactionEntryRepository.restoreByIds([entry.id]);
            }

            if (isDefined(entry) && !isEntryCurrent) {
                yield* transactionEntryRepository.updateById(entry.id, { amount, type });
            }

            if (isNotEmptyArray(extraIds)) {
                yield* transactionEntryRepository.archiveByIds(extraIds);
            }

            return !isLive || !isHeaderCurrent || !isEntryLive || !isEntryCurrent || isNotEmptyArray(extraIds);
        });

        return {
            reconcile: Effect.fn('SplitAdjustmentService.reconcile')(function* (accountIds: readonly number[] | null) {
                const baseInstrument = yield* exchangeRatesService.getBaseInstrument();

                if (!isDefined(baseInstrument)) {
                    return;
                }

                yield* Db.transaction(
                    Effect.gen(function* () {
                        const accounts = (yield* accountRepository.findOwnActiveAccounts).filter(
                            account => isDefined(account.syncId) && (!isDefined(accountIds) || accountIds.includes(account.id))
                        );
                        const holdings = yield* wealthSeriesService.loadSplitHoldings(baseInstrument.id, accounts);
                        const plans = holdings.flatMap(holding =>
                            accounts
                                .filter(account => account.id === holding.accountId)
                                .flatMap(account => {
                                    const deriveSplitSyncId = (day: string) =>
                                        deriveSyncId(splitAdjustmentNamespace, `${account.syncId}:${day}`);
                                    const ownDayOf = (movement: AccountSplitMovementInterface) =>
                                        [movement.day, ...holding.splits.map(split => split.eventDate)].find(
                                            day => movement.isAdjustment && movement.syncId === deriveSplitSyncId(day)
                                        );

                                    return expectSplitAdjustments(
                                        holding.splits,
                                        holding.movements.filter(movement => !isDefined(ownDayOf(movement))),
                                        holding.movements.flatMap(movement => {
                                            const day = ownDayOf(movement);

                                            return isDefined(day) ? [{ ...movement, day }] : [];
                                        }),
                                        holding.coveredUntil
                                    )
                                        .filter(expected => expected.isSettled)
                                        .map((expected): SplitAdjustmentPlanInterface => ({
                                            accountId: account.id,
                                            syncZone: account.syncZone,
                                            syncId: deriveSplitSyncId(expected.day),
                                            entrySyncId: deriveSplitSyncId(`${expected.day}:entry`),
                                            day: expected.day,
                                            amount: convertToMicroUnits(expected.units)
                                        }));
                                })
                        );

                        if (!isNotEmptyArray(plans)) {
                            return;
                        }

                        const stored = yield* transactionRepository.findWithEntriesBySyncIds(plans.map(plan => plan.syncId));
                        const changedPlans = yield* Effect.filter(plans, plan =>
                            write(
                                plan,
                                stored.find(transaction => transaction.syncZone === plan.syncZone && transaction.syncId === plan.syncId),
                                baseInstrument.id
                            )
                        );

                        yield* accountBalanceIncrementalService.updateBalancesByAccountIds([
                            ...new Set(changedPlans.map(plan => plan.accountId))
                        ]);
                    })
                );
            })
        };
    })
}) {
    static readonly layer = Layer.effect(SplitAdjustmentService, SplitAdjustmentService.make).pipe(
        Layer.provide([
            AccountRepository.layer,
            ExchangeRatesService.layer,
            WealthSeriesService.layer,
            TransactionRepository.layer,
            TransactionEntryRepository.layer,
            AccountBalanceIncrementalService.layer
        ])
    );
}
