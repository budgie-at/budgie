import {
    AccountBalanceRepository,
    Db,
    SyncRepository,
    TransactionEntryRepository,
    TransactionEntryTypeEnum,
    TransactionRepository,
    TransactionTypeEnum
} from '@budgie/contracts';
import { EntryBaseValuationService, formatUtcDay } from '@budgie/market';
import { millisecondsInDay } from 'date-fns/constants';
import { min } from 'date-fns/min';
import { subMilliseconds } from 'date-fns/subMilliseconds';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { isDefined, isEmptyArray, isPositiveNumber } from '@rnw-community/shared';

import type {
    LedgerMovementInterface,
    SyncEntityInterface,
    TransactionCreateEntityInterface,
    TransactionWithEntriesEntityInterface
} from '@budgie/contracts';
import type { EntryBaseValuationInterface } from '@budgie/market';

export class BalanceAdjustmentService extends Context.Service<BalanceAdjustmentService>()('@budgie/ledger/BalanceAdjustmentService', {
    make: Effect.gen(function* () {
        const accountBalanceRepository = yield* AccountBalanceRepository;
        const syncRepository = yield* SyncRepository;
        const transactionRepository = yield* TransactionRepository;
        const transactionEntryRepository = yield* TransactionEntryRepository;
        const entryBaseValuationService = yield* EntryBaseValuationService;
        const maximumValuationGapDays = 31;
        const millisecondsBeforeOldestEntry = 1_000;

        const create = Effect.fn('BalanceAdjustmentService.create')(function* (
            accountId: number,
            delta: number,
            metadata: Pick<TransactionCreateEntityInterface, 'title' | 'comment' | 'externalSource' | 'operatedAt'>,
            preparedValuation?: EntryBaseValuationInterface
        ) {
            const isIncome = isPositiveNumber(delta);
            const amount = Math.abs(delta);
            const valuation =
                preparedValuation ??
                (yield* entryBaseValuationService.valueMicroUnitEntry({ accountId, amount, operatedAt: metadata.operatedAt }));

            const transaction = yield* transactionRepository.create({
                type: TransactionTypeEnum.ADJUSTMENT,
                ...metadata,
                externalId: null,
                exchangeRate: valuation.baseExchangeRate ?? 1,
                fromAccountId: isIncome ? null : accountId,
                toAccountId: isIncome ? accountId : null,
                updatedBy: null
            });

            yield* transactionEntryRepository.create({
                accountId,
                transactionId: transaction.id,
                categoryId: null,
                mccCategoryId: null,
                amount,
                type: isIncome ? TransactionEntryTypeEnum.DEBIT : TransactionEntryTypeEnum.CREDIT,
                exchangeRate: valuation.baseExchangeRate ?? 1,
                baseInstrumentId: valuation.baseInstrumentId,
                baseExchangeRate: valuation.baseExchangeRate,
                baseAmount: valuation.baseAmount
            });

            return transaction.id;
        });

        const getCountedAmount = (
            adjustment: TransactionWithEntriesEntityInterface | null | undefined,
            accountId: number,
            reconciledAt: Date
        ): number =>
            isDefined(adjustment) && !isDefined(adjustment.deletedAt) && adjustment.operatedAt <= reconciledAt
                ? adjustment.entries
                      .filter(entry => entry.accountId === accountId)
                      .reduce((sum, entry) => sum + (entry.type === TransactionEntryTypeEnum.DEBIT ? entry.amount : -entry.amount), 0)
                : 0;

        const rebase = Effect.fnUntraced(function* (sync: SyncEntityInterface) {
            const { accountId, reconciledAt, reconciledBalance, reconciliationTransactionId } = sync;
            if (!isDefined(reconciledAt) || !isDefined(reconciledBalance)) {
                return;
            }

            const adjustment = isDefined(reconciliationTransactionId)
                ? yield* transactionRepository.getByIdWithEntries(reconciliationTransactionId)
                : null;
            const countedAmount = getCountedAmount(adjustment, accountId, reconciledAt);
            const targetAmount =
                reconciledBalance - (yield* accountBalanceRepository.getLedgerBalanceUntil(accountId, reconciledAt)) + countedAmount;

            if (targetAmount === countedAmount && (targetAmount !== 0 || !isDefined(adjustment))) {
                return;
            }

            if (isDefined(adjustment)) {
                yield* transactionRepository.deleteById(adjustment.id);
            }

            const oldestAt = yield* transactionRepository.getTransactionTimeByAccountId(accountId, 'earliest');
            const operatedAt = min([reconciledAt, subMilliseconds(oldestAt ?? reconciledAt, millisecondsBeforeOldestEntry)]);
            const nextTransactionId =
                targetAmount === 0
                    ? null
                    : yield* create(accountId, targetAmount, {
                          operatedAt,
                          title: adjustment?.title ?? '',
                          comment: adjustment?.comment ?? '',
                          externalSource: null
                      });

            yield* syncRepository.update(sync.id, { reconciliationTransactionId: nextTransactionId });
        });

        return {
            create: (accountId: number, delta: number, operatedAt: Date, title: string = '') =>
                create(accountId, delta, { operatedAt, title, comment: '', externalSource: null }),
            createFromSource: (
                accountId: number,
                delta: number,
                operatedAt: Date,
                metadata: Pick<TransactionCreateEntityInterface, 'title' | 'externalSource'>
            ) => create(accountId, delta, { ...metadata, operatedAt, comment: '' }),
            createManyFromSource: Effect.fn('BalanceAdjustmentService.createManyFromSource')(
                function* (
                    accountId: number,
                    microUnitAdjustments: readonly Pick<LedgerMovementInterface, 'amount' | 'operatedAt'>[],
                    metadata: Pick<TransactionCreateEntityInterface, 'title' | 'externalSource'>
                ) {
                    const utcDays = microUnitAdjustments.map(({ operatedAt }) => Date.parse(formatUtcDay(operatedAt)) / millisecondsInDay);
                    let start = 0;

                    while (start < utcDays.length) {
                        let end = start + 1;

                        while (end < utcDays.length && Math.abs(utcDays[end] - utcDays[end - 1]) <= maximumValuationGapDays) {
                            end += 1;
                        }

                        const group = microUnitAdjustments.slice(start, end);
                        const valuations = yield* entryBaseValuationService.valueMicroUnitEntries(
                            group.map(({ amount, operatedAt }) => ({ accountId, amount: Math.abs(amount), operatedAt }))
                        );

                        yield* Effect.forEach(
                            group,
                            ({ amount, operatedAt }, index) =>
                                create(accountId, amount, { ...metadata, operatedAt, comment: '' }, valuations[index]),
                            { discard: true }
                        );
                        start = end;
                    }
                },
                (effect, _accountId, microUnitAdjustments) => (isEmptyArray(microUnitAdjustments) ? Effect.void : Db.transaction(effect))
            ),
            rebaseReconciliations: Effect.fn('BalanceAdjustmentService.rebaseReconciliations')(function* (accountIds: number[]) {
                const reconciledSyncs = yield* syncRepository.findReconciledByAccountIds(accountIds);
                yield* Effect.forEach(reconciledSyncs, rebase, { discard: true });
            })
        };
    })
}) {
    static readonly layer = Layer.effect(BalanceAdjustmentService, BalanceAdjustmentService.make).pipe(
        Layer.provide([
            AccountBalanceRepository.layer,
            SyncRepository.layer,
            TransactionRepository.layer,
            TransactionEntryRepository.layer,
            EntryBaseValuationService.layer
        ])
    );
}
