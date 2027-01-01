import {
    AccountTypeEnum,
    convertFromMicroUnits,
    ExternalSourceEnum,
    TransactionConsolidationTypeEnum,
    TransactionEntityTable,
    TransactionEntryEntityTable,
    TransactionEntryTypeEnum
} from '@budgie/contracts';
import { TransactionService } from '@budgie/ledger';
import { expect, layer } from '@effect/vitest';
import { and, eq } from 'drizzle-orm';
import * as Effect from 'effect/Effect';

import { isDefined } from '@rnw-community/shared';

import { expectConsolidationParent, fetchLedgerBalances } from '../harness/consolidation-revert-audit';
import { parentConsolidationSource } from '../harness/iban-bridge-topology';
import { AMOUNT, MINUTE, OPERATED_AT, SECOND, seedOwnTransferAccounts } from '../harness/own-transfer-fixture';
import { runConsolidation } from '../harness/run-consolidation';
import { rebuildStoredBalances, testDb, testQueryService, testSeedService, TestLayer } from '../harness/test-context';

const seedPairAndSecondIncome = (gap: number) =>
    Effect.gen(function* () {
        const seeded = yield* seedOwnTransferAccounts;
        yield* seeded.expense('out-0', 0);
        yield* seeded.income('in-0', SECOND);
        const second = yield* seeded.income('in-1', gap);
        yield* runConsolidation();
        yield* runConsolidation();

        return { ...seeded, second };
    });

const fetchPairs = () => testQueryService.fetchCanonicalsOfType(TransactionConsolidationTypeEnum.TRANSFER_PAIR);

const fetchParentId = (transactionId: number) =>
    testQueryService.fetchTransactionById(transactionId).pipe(Effect.map(transaction => transaction.consolidationParentTransactionId));

const seedDirectTransfer = (
    fromAccountId: number,
    toAccountId: number,
    consolidationType: TransactionConsolidationTypeEnum | null = null
) =>
    testSeedService.directTransfer({
        consolidationType,
        exchangeRate: 1,
        operatedAt: OPERATED_AT,
        sourceAccountId: fromAccountId,
        sourceAmount: AMOUNT,
        sourceEntryExchangeRate: 1,
        targetAccountId: toAccountId,
        targetAmount: AMOUNT,
        toIban: null
    });

const seedArchivedCsvTransfer = (consolidationType: TransactionConsolidationTypeEnum | null) =>
    Effect.gen(function* () {
        const { expense, income, toAccount } = yield* seedOwnTransferAccounts;
        const source = yield* testSeedService.account({ title: 'Archived source', type: AccountTypeEnum.BANK, isActive: false });
        const target = yield* testSeedService.account({ title: 'Archived target', type: AccountTypeEnum.BANK, isActive: false });
        const transfer = yield* seedDirectTransfer(source.id, target.id, consolidationType);
        yield* testSeedService.updateTransaction(transfer.id, { externalSource: ExternalSourceEnum.CSV });
        const received = yield* income('privat-income', 120 * MINUTE);
        yield* testSeedService.updateTransaction(received.id, { externalSource: ExternalSourceEnum.PRIVATBANK });

        return { expense, received, target, toAccount, transfer };
    });

layer(TestLayer)('consolidation/existing-transfer-second-income', it => {
    it.effect.each([
        { name: '2 seconds', gap: 2 * SECOND },
        { name: '60 minutes', gap: 60 * MINUTE }
    ])('keeps a second real income $name after the merged one', ({ gap }) =>
        Effect.gen(function* () {
            const { balances, second } = yield* seedPairAndSecondIncome(gap);

            yield* runConsolidation();

            expect(yield* balances).toEqual([-AMOUNT, 2 * AMOUNT]);
            expect(yield* fetchParentId(second.id)).toBeNull();
        })
    );

    it.effect('pairs the late second expense with the second income', () =>
        Effect.gen(function* () {
            const { balances, expense, second } = yield* seedPairAndSecondIncome(60 * MINUTE);

            const lateExpense = yield* expense('out-1', 60 * MINUTE);
            yield* rebuildStoredBalances;
            yield* runConsolidation();

            const canonicalId = yield* fetchParentId(second.id);
            expect(isDefined(canonicalId)).toBe(true);
            yield* expectConsolidationParent(lateExpense.id, Number(canonicalId));
            expect(yield* fetchPairs()).toHaveLength(2);
            expect(yield* balances).toEqual([-2 * AMOUNT, 2 * AMOUNT]);
        })
    );

    it.effect('changes no balance after one of two equal pairs is unmerged', () =>
        Effect.gen(function* () {
            const transactionService = yield* TransactionService;
            const { balances, expense, income } = yield* seedOwnTransferAccounts;
            yield* expense('out-0', 0);
            yield* income('in-0', SECOND);
            yield* expense('out-1', 2 * SECOND);
            yield* income('in-1', 3 * SECOND);
            yield* runConsolidation();
            const [pair] = yield* fetchPairs();
            yield* transactionService.revertConsolidationByUser(pair.id);
            const unmerged = yield* balances;

            yield* runConsolidation();
            yield* runConsolidation();

            expect(unmerged).toEqual([-2 * AMOUNT, 2 * AMOUNT]);
            expect(yield* balances).toEqual(unmerged);
        })
    );

    it.effect('keeps a payment from someone else that matches a recent own transfer', () =>
        Effect.gen(function* () {
            const { balances, expense, income } = yield* seedOwnTransferAccounts;
            yield* expense('out-0', 0);
            yield* income('in-0', SECOND);
            yield* runConsolidation();

            const payment = yield* income('from-someone-else', 30 * MINUTE);
            yield* testSeedService.updateTransaction(payment.id, { title: 'From Alice' });
            yield* rebuildStoredBalances;
            yield* runConsolidation();

            expect(yield* balances).toEqual([-AMOUNT, 2 * AMOUNT]);
            expect(yield* fetchParentId(payment.id)).toBeNull();
        })
    );

    it.effect.each([
        { name: 'manual', externalSource: null },
        { name: 'CSV', externalSource: ExternalSourceEnum.CSV }
    ])('absorbs one bank income into a $name transfer and keeps the next one', ({ externalSource }) =>
        Effect.gen(function* () {
            const { balances, fromAccount, income, toAccount } = yield* seedOwnTransferAccounts;
            const transfer = yield* seedDirectTransfer(fromAccount.id, toAccount.id);
            yield* testSeedService.updateTransaction(transfer.id, { externalSource });
            const duplicate = yield* income('in-0', SECOND);
            const second = yield* income('in-1', 60 * MINUTE);

            yield* runConsolidation();
            yield* runConsolidation();

            expect(isDefined(yield* fetchParentId(duplicate.id))).toBe(true);
            expect(yield* fetchParentId(second.id)).toBeNull();
            expect(yield* balances).toEqual([-AMOUNT, 2 * AMOUNT]);
        })
    );

    it.effect.each([
        { name: 'a pair whose income came from a CSV import', externalSource: ExternalSourceEnum.CSV, isConverted: false },
        { name: 'a pair whose income came from a manual entry', externalSource: null, isConverted: false },
        { name: 'a converted transfer that took a CSV income', externalSource: ExternalSourceEnum.CSV, isConverted: true }
    ])('absorbs a bank income into $name', ({ externalSource, isConverted }) =>
        Effect.gen(function* () {
            const { balances, expense, fromAccount, income, toAccount } = yield* seedOwnTransferAccounts;
            const outgoing = yield* isConverted ? seedDirectTransfer(fromAccount.id, toAccount.id) : expense('out-0', 0);
            yield* testSeedService.updateTransaction(outgoing.id, { externalSource: ExternalSourceEnum.MONOBANK });
            const imported = yield* income('imported-income', SECOND);
            yield* testSeedService.updateTransaction(imported.id, { externalSource });
            yield* runConsolidation();
            expect(yield* fetchPairs()).toHaveLength(1);

            const bankIncome = yield* income('bank-income', 60 * MINUTE);
            yield* rebuildStoredBalances;
            yield* runConsolidation();

            expect(isDefined(yield* fetchParentId(bankIncome.id))).toBe(true);
            expect(yield* balances).toEqual([-AMOUNT, AMOUNT]);
        })
    );

    it.effect('retargets a transfer off its archived destination with one bank income and keeps the next one', () =>
        Effect.gen(function* () {
            const { fromAccount, income, toAccount } = yield* seedOwnTransferAccounts;
            const archived = yield* testSeedService.account({ title: 'Archived', type: AccountTypeEnum.BANK_SYNC, isActive: false });
            const transfer = yield* seedDirectTransfer(fromAccount.id, archived.id);
            yield* testSeedService.updateTransaction(transfer.id, { externalSource: ExternalSourceEnum.MONOBANK });
            yield* income('in-0', SECOND);
            const second = yield* income('in-1', MINUTE);

            yield* runConsolidation();
            yield* runConsolidation();

            expect(yield* fetchParentId(second.id)).toBeNull();
            expect((yield* fetchLedgerBalances([fromAccount.id, toAccount.id])).map(([, amount]) => amount)).toEqual([-AMOUNT, 2 * AMOUNT]);
        })
    );

    it.effect.each([
        { name: 'bank transfer', externalSource: ExternalSourceEnum.MONOBANK, isLegRemoved: false },
        { name: 'CSV transfer without its sending side', externalSource: ExternalSourceEnum.CSV, isLegRemoved: true }
    ])('keeps an income on the sending card next to a $name to a hidden account', ({ externalSource, isLegRemoved }) =>
        Effect.gen(function* () {
            const { income, toAccount: card } = yield* seedOwnTransferAccounts;
            const hidden = yield* testSeedService.account({ title: 'Hidden', type: AccountTypeEnum.BANK_SYNC, isActive: false });
            const transfer = yield* seedDirectTransfer(card.id, hidden.id);
            yield* testSeedService.updateTransaction(transfer.id, { externalSource });
            if (isLegRemoved) {
                yield* testDb
                    .update(TransactionEntryEntityTable)
                    .set({ deletedAt: OPERATED_AT })
                    .where(
                        and(eq(TransactionEntryEntityTable.transactionId, transfer.id), eq(TransactionEntryEntityTable.accountId, card.id))
                    );
            }
            const received = yield* income('in-0', MINUTE);
            yield* testSeedService.updateTransaction(received.id, {
                externalSource: isLegRemoved ? ExternalSourceEnum.PRIVATBANK : ExternalSourceEnum.MONOBANK
            });

            yield* runConsolidation();

            expect(yield* fetchParentId(received.id)).toBeNull();
            expect((yield* fetchLedgerBalances([card.id, hidden.id])).map(([, amount]) => amount)).toEqual([
                isLegRemoved ? AMOUNT : 0,
                AMOUNT
            ]);
        })
    );

    it.effect('keeps a second income after the bank changes the amount of the merged one', () =>
        Effect.gen(function* () {
            const transactionService = yield* TransactionService;
            const { expense, income, toAccount } = yield* seedOwnTransferAccounts;
            yield* expense('out-0', 0);
            const first = yield* income('in-0', SECOND);
            yield* runConsolidation();
            const settledAmount = convertFromMicroUnits(AMOUNT) + 0.05;
            yield* transactionService.bulkUpdateImported([
                {
                    ...first,
                    amount: settledAmount,
                    tagIds: [],
                    entries: [
                        {
                            accountId: toAccount.id,
                            amount: settledAmount,
                            type: TransactionEntryTypeEnum.DEBIT,
                            externalId: 'in-0',
                            categoryId: null,
                            mccCategoryId: null,
                            exchangeRate: 1,
                            toIban: null
                        }
                    ]
                }
            ]);

            const second = yield* income('in-1', MINUTE);
            yield* rebuildStoredBalances;
            yield* runConsolidation();

            expect(yield* fetchParentId(second.id)).toBeNull();
        })
    );

    it.effect('keeps a second income while the merged one has not arrived from cloud sync', () =>
        Effect.gen(function* () {
            const { expense, income } = yield* seedOwnTransferAccounts;
            yield* expense('out-0', 0);
            const first = yield* income('in-0', SECOND);
            yield* runConsolidation();
            yield* testDb
                .update(TransactionEntityTable)
                .set({ consolidationParentTransactionId: null })
                .where(eq(TransactionEntityTable.id, first.id));

            const second = yield* income('in-1', MINUTE);
            yield* rebuildStoredBalances;
            yield* runConsolidation();

            expect(yield* fetchParentId(second.id)).toBeNull();
        })
    );

    it.effect.each([
        { name: 'empty', externalId: '' },
        { name: 'missing', externalId: null }
    ])('keeps a second CSV income when transaction ids are $name', ({ externalId }) =>
        Effect.gen(function* () {
            const { balances, expense, income } = yield* seedOwnTransferAccounts;
            yield* expense('out-0', 0);
            const first = yield* income(externalId, SECOND);
            const second = yield* income(externalId, MINUTE);
            yield* testSeedService.updateTransaction(first.id, { externalSource: ExternalSourceEnum.CSV });
            yield* testSeedService.updateTransaction(second.id, { externalSource: ExternalSourceEnum.CSV });

            yield* runConsolidation();
            yield* runConsolidation();

            expect(yield* fetchParentId(second.id)).toBeNull();
            expect(yield* balances).toEqual([-AMOUNT, 2 * AMOUNT]);
        })
    );

    it.effect.each([
        { name: 'the active card', isArchived: false, externalSource: ExternalSourceEnum.PRIVATBANK },
        { name: 'the archived card', isArchived: true, externalSource: ExternalSourceEnum.PRIVATBANK },
        { name: 'another bank', isArchived: true, externalSource: ExternalSourceEnum.MONOBANK }
    ])('keeps the PrivatBank income when an archived CSV transfer holds an income from $name', ({ isArchived, externalSource }) =>
        Effect.gen(function* () {
            const { received, target, toAccount, transfer } = yield* seedArchivedCsvTransfer(
                TransactionConsolidationTypeEnum.TRANSFER_PAIR
            );
            const first = yield* testSeedService.bankPairIncome(
                { externalId: 'merged-income', operatedAt: OPERATED_AT },
                { accountId: isArchived ? target.id : toAccount.id, amount: AMOUNT }
            );
            yield* testSeedService.updateTransaction(first.id, { externalSource });
            yield* parentConsolidationSource(first.id, transfer.id);

            yield* runConsolidation();

            expect(yield* fetchParentId(received.id)).toBeNull();
            yield* expectConsolidationParent(first.id, transfer.id);
            expect(yield* fetchLedgerBalances([target.id, toAccount.id])).toEqual([
                [target.id, AMOUNT],
                [toAccount.id, AMOUNT]
            ]);
        })
    );

    it.effect.each([
        { name: 'holds only an expense', consolidationType: TransactionConsolidationTypeEnum.TRANSFER_PAIR },
        { name: 'has never been merged', consolidationType: null }
    ])('absorbs the first PrivatBank income when an archived CSV transfer $name', ({ consolidationType }) =>
        Effect.gen(function* () {
            const { expense, received, target, toAccount, transfer } = yield* seedArchivedCsvTransfer(consolidationType);
            if (isDefined(consolidationType)) {
                const merged = yield* expense();
                yield* testSeedService.updateTransaction(merged.id, { externalSource: ExternalSourceEnum.PRIVATBANK });
                yield* parentConsolidationSource(merged.id, transfer.id);
            }

            yield* runConsolidation();

            const canonicalId = yield* fetchParentId(transfer.id);
            expect(isDefined(canonicalId)).toBe(true);
            expect(yield* fetchParentId(received.id)).toBe(canonicalId);
            expect(yield* fetchLedgerBalances([target.id, toAccount.id])).toEqual([
                [target.id, 0],
                [toAccount.id, AMOUNT]
            ]);
        })
    );

    it.effect('keeps a second income next to an older merged transfer to an archived account', () =>
        Effect.gen(function* () {
            const { fromAccount, income } = yield* seedOwnTransferAccounts;
            const archived = yield* testSeedService.account({ title: 'Archived', type: AccountTypeEnum.BANK_SYNC, isActive: false });
            const transfer = yield* seedDirectTransfer(fromAccount.id, archived.id, TransactionConsolidationTypeEnum.TRANSFER_PAIR);
            yield* testSeedService.updateTransaction(transfer.id, { externalSource: ExternalSourceEnum.MONOBANK });
            const merged = yield* income('in-0', SECOND);
            yield* parentConsolidationSource(merged.id, transfer.id);
            const second = yield* income('in-1', MINUTE);

            yield* runConsolidation();

            expect(yield* fetchParentId(second.id)).toBeNull();
        })
    );
});
