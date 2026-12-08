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

export class SplitAdjustmentService extends Context.Service<SplitAdjustmentService>()('@budgie/ledger/SplitAdjustmentService', {
    make: Effect.gen(function* () {
        const accountRepository = yield* AccountRepository;
        const exchangeRatesService = yield* ExchangeRatesService;
        const wealthSeriesService = yield* WealthSeriesService;
        const transactionRepository = yield* TransactionRepository;
        const transactionEntryRepository = yield* TransactionEntryRepository;
        const accountBalanceIncrementalService = yield* AccountBalanceIncrementalService;
        const splitAdjustmentNamespace = 'f8d6ef00-89d4-42c5-8305-f1903d13509b';

        const write = Effect.fnUntraced(function* (
            plan: SplitAdjustmentPlanInterface,
            stored: TransactionWithEntriesEntityInterface | undefined,
            baseInstrumentId: number
        ) {
            const isIncome = isPositiveNumber(plan.amount);
            const amount = Math.abs(plan.amount);
            const type = isIncome ? TransactionEntryTypeEnum.DEBIT : TransactionEntryTypeEnum.CREDIT;
            const accounts = { fromAccountId: isIncome ? null : plan.accountId, toAccountId: isIncome ? plan.accountId : null };
            const entry = stored?.entries.find(storedEntry => storedEntry.syncId === plan.entrySyncId);

            if (!isDefined(stored) || !isDefined(entry)) {
                if (amount === 0 || isDefined(stored)) {
                    return false;
                }

                const transaction = yield* transactionRepository.create({
                    ...accounts,
                    syncId: plan.syncId,
                    type: TransactionTypeEnum.ADJUSTMENT,
                    title: '',
                    comment: '',
                    externalId: null,
                    externalSource: null,
                    operatedAt: DateTime.toDateUtc(DateTime.makeUnsafe(plan.day)),
                    exchangeRate: 1,
                    updatedBy: null
                });

                yield* transactionEntryRepository.create({
                    syncId: plan.entrySyncId,
                    accountId: plan.accountId,
                    transactionId: transaction.id,
                    categoryId: null,
                    mccCategoryId: null,
                    amount,
                    type,
                    exchangeRate: 1,
                    baseInstrumentId,
                    baseExchangeRate: 0,
                    baseAmount: 0
                });

                return true;
            }

            const isLive = !isDefined(stored.deletedAt);

            if (amount === 0) {
                yield* transactionRepository.archiveByIds(isLive ? [stored.id] : []);

                return isLive;
            }

            const isDirectionCurrent = stored.toAccountId === accounts.toAccountId;
            const isEntryCurrent = entry.amount === amount && entry.type === type;

            yield* transactionRepository.restoreByIds(isLive ? [] : [stored.id]);

            if (!isDirectionCurrent) {
                yield* transactionRepository.updateById(stored.id, accounts);
            }

            if (!isEntryCurrent) {
                yield* transactionEntryRepository.updateById(entry.id, { amount, type });
            }

            return !isLive || !isDirectionCurrent || !isEntryCurrent;
        });

        return {
            reconcile: Effect.fn('SplitAdjustmentService.reconcile')(
                function* (accountIds: readonly number[] | null) {
                    const baseInstrument = yield* exchangeRatesService.getBaseInstrument();

                    if (!isDefined(baseInstrument)) {
                        return;
                    }

                    const accounts = (yield* accountRepository.getAllActiveAccounts).filter(
                        account => isDefined(account.syncId) && (!isDefined(accountIds) || accountIds.includes(account.id))
                    );
                    const holdings = yield* wealthSeriesService.loadSplitHoldings(baseInstrument.id, accounts);
                    const plans = holdings.flatMap(holding => {
                        const accountSyncId = accounts.find(account => account.id === holding.accountId)?.syncId ?? '';
                        const deriveSplitSyncId = (day: string) => deriveSyncId(splitAdjustmentNamespace, `${accountSyncId}:${day}`);
                        const ownSyncIds = new Set(holding.splits.map(split => deriveSplitSyncId(split.eventDate)));

                        return expectSplitAdjustments(
                            holding.splits,
                            holding.movements.filter(movement => !ownSyncIds.has(movement.syncId ?? ''))
                        ).map((expected): SplitAdjustmentPlanInterface => ({
                            accountId: holding.accountId,
                            syncId: deriveSplitSyncId(expected.day),
                            entrySyncId: deriveSplitSyncId(`${expected.day}:entry`),
                            day: expected.day,
                            amount: convertToMicroUnits(expected.units)
                        }));
                    });

                    if (!isNotEmptyArray(plans)) {
                        return;
                    }

                    const stored = yield* transactionRepository.findWithEntriesBySyncIds(plans.map(plan => plan.syncId));
                    const changedPlans = yield* Effect.filter(plans, plan =>
                        write(
                            plan,
                            stored.find(transaction => transaction.syncId === plan.syncId),
                            baseInstrument.id
                        )
                    );

                    yield* accountBalanceIncrementalService.updateBalancesByAccountIds([
                        ...new Set(changedPlans.map(plan => plan.accountId))
                    ]);
                },
                effect => Db.transaction(effect)
            )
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
