import { ConsolidationCoordinatorService } from '@budgie/consolidation';
import {
    ExternalSourceEnum,
    PRECISION,
    TransactionEntityTable,
    TransactionEntryEntityTable,
    TransactionEntryTypeEnum,
    TransactionTagsRepository,
    TransactionUpdatedByEnum
} from '@budgie/contracts';
import { expect, layer } from '@effect/vitest';
import { eq } from 'drizzle-orm';
import * as Effect from 'effect/Effect';

import { fetchOwnLedgerEntries } from '../harness/consolidation-revert-audit';
import {
    fetchBridgeCanonicalId,
    IBAN_BRIDGE_EUR_AMOUNT,
    IBAN_BRIDGE_OPERATED_AT,
    IBAN_BRIDGE_TARGET_IBAN,
    IBAN_BRIDGE_TRANSFER_MCC,
    IBAN_BRIDGE_UAH_AMOUNT,
    IBAN_BRIDGE_UAH_TO_EUR_RATE,
    seedIbanBridgeIncomeLeg,
    seedIbanBridgeLegs,
    seedIbanBridgeSourceExpense,
    seedIbanBridgeTargetIncome,
    seedIbanBridgeTopology
} from '../harness/iban-bridge-topology';
import { after, AMOUNT, OPERATED_AT, SECOND, seedOwnTransferAccounts } from '../harness/own-transfer-fixture';
import { expectSecondConsolidationRunStable, runConsolidation } from '../harness/run-consolidation';
import { rebuildStoredBalances, testDb, testQueryService, testSeedService, TestLayer, unconsolidateById } from '../harness/test-context';

const ARRIVAL_ORDERS = [
    ['transfer', 'expense'],
    ['transfer', 'income'],
    ['transfer', 'expense', 'income'],
    ['transfer', 'income', 'expense'],
    ['expense', 'transfer', 'income'],
    ['income', 'transfer', 'expense'],
    ['expense', 'income', 'transfer']
] as const;

const consolidateNewRow = Effect.andThen(rebuildStoredBalances, runConsolidation());

const seedFee = (transactionId: number, accountId: number, amount: number) =>
    testDb.insert(TransactionEntryEntityTable).values({ accountId, amount, transactionId, type: TransactionEntryTypeEnum.FEE });

const updateTransaction = (id: number, input: Partial<typeof TransactionEntityTable.$inferInsert>) =>
    testDb.update(TransactionEntityTable).set(input).where(eq(TransactionEntityTable.id, id));

const fetchParentId = (id: number) =>
    testQueryService.fetchTransactionById(id).pipe(Effect.map(transaction => transaction.consolidationParentTransactionId ?? 0));

const readUserData = Effect.fnUntraced(function* (id: number) {
    const tags = yield* (yield* TransactionTagsRepository).findByTransactionId(id);

    return { comment: (yield* testQueryService.fetchTransactionById(id)).comment, tagIds: tags.map(tag => tag.tagId) };
});

const annotate = Effect.fnUntraced(function* (id: number) {
    const { id: tagId } = yield* testSeedService.tag('Savings goal');
    yield* updateTransaction(id, { comment: 'For the holidays', updatedBy: TransactionUpdatedByEnum.USER });
    yield* testSeedService.transactionTag(id, tagId);

    return { comment: 'For the holidays', tagIds: [tagId] };
});

const fetchLiveFeeAmounts = (id: number) =>
    fetchOwnLedgerEntries(id).pipe(
        Effect.map(entries => entries.filter(entry => entry.type === TransactionEntryTypeEnum.FEE).map(entry => entry.amount))
    );

const seedManualTransfer = (sourceAccountId: number, targetAccountId: number) =>
    testSeedService.directTransfer({
        exchangeRate: 1,
        operatedAt: OPERATED_AT,
        sourceAccountId,
        sourceAmount: AMOUNT,
        sourceEntryExchangeRate: 1,
        targetAccountId,
        targetAmount: AMOUNT,
        toIban: null
    });

const seedRows = Effect.gen(function* () {
    const { balances, expense, fromAccount, income, toAccount } = yield* seedOwnTransferAccounts;
    const transfer = () => seedManualTransfer(fromAccount.id, toAccount.id);

    return { accounts: { expense: fromAccount, income: toAccount }, balances, rows: { expense, income, transfer } };
});

layer(TestLayer)('consolidation/manual-transfer-user-data', it => {
    it.effect.each(ARRIVAL_ORDERS.map(order => ({ order })))(
        'counts an edited manual transfer once and shows its comment and tags when the rows arrive as $order',
        ({ order }) =>
            Effect.gen(function* () {
                const { balances, rows } = yield* seedRows;
                const ids = yield* Effect.forEach(order, row =>
                    Effect.gen(function* () {
                        const { id } = yield* rows[row]();

                        if (row === 'transfer') {
                            yield* annotate(id);
                        }

                        yield* consolidateNewRow;

                        return id;
                    })
                );
                const manualId = ids[order.findIndex(row => row === 'transfer')];
                const mergedId = yield* fetchParentId(manualId);
                const userData = { comment: 'For the holidays', tagIds: [expect.any(Number)] };

                expect(yield* balances).toEqual([-AMOUNT, AMOUNT]);
                expect(new Set(yield* Effect.forEach(ids, fetchParentId))).toEqual(new Set([mergedId]));
                expect(yield* readUserData(mergedId)).toEqual(userData);
                yield* expectSecondConsolidationRunStable();

                yield* unconsolidateById(mergedId);

                expect(yield* readUserData(manualId)).toEqual(userData);
            })
    );

    it.effect('leaves a merged transfer alone after the user edited it', () =>
        Effect.gen(function* () {
            const { rows } = yield* seedRows;
            const { id } = yield* rows.transfer();
            yield* rows.expense();
            yield* consolidateNewRow;
            yield* updateTransaction(yield* fetchParentId(id), { updatedBy: TransactionUpdatedByEnum.USER });
            const income = yield* rows.income();

            yield* consolidateNewRow;

            expect(yield* fetchParentId(income.id)).toBe(0);
        })
    );

    it.effect.each(ARRIVAL_ORDERS.flatMap(order => [1, 1.5].map(bankFee => ({ bankFee, order }))))(
        'counts the bank fee of $bankFee once next to a typed fee of 1 when the rows arrive as $order',
        ({ bankFee, order }) =>
            Effect.gen(function* () {
                const { accounts, balances, rows } = yield* seedRows;
                const ids = yield* Effect.forEach(order, row =>
                    Effect.gen(function* () {
                        const { id } = yield* rows[row]();

                        yield* row === 'transfer'
                            ? Effect.forEach([accounts.expense, accounts.income], account => seedFee(id, account.id, PRECISION))
                            : seedFee(id, accounts[row].id, bankFee * PRECISION);
                        yield* consolidateNewRow;

                        return id;
                    })
                );
                const arrived = new Set<string>(order);
                const expected = [
                    -AMOUNT - (arrived.has('expense') ? bankFee : 1) * PRECISION,
                    AMOUNT - (arrived.has('income') ? bankFee : 1) * PRECISION
                ];
                const mergedId = yield* fetchParentId(ids[0]);

                expect(yield* balances).toEqual(expected);
                expect(yield* Effect.flatMap(ConsolidationCoordinatorService, service => service.repairMissingTransferFees())).toBe(0);
                expect(yield* balances).toEqual(expected);

                yield* unconsolidateById(mergedId);

                expect(yield* Effect.forEach(ids, fetchLiveFeeAmounts)).toEqual(
                    order.map(row => (row === 'transfer' ? [PRECISION, PRECISION] : [bankFee * PRECISION]))
                );
            })
    );

    it.effect('keeps the comment, the tags and one bank fee when the transfer joins an IBAN bridge', () =>
        Effect.gen(function* () {
            const { bridgeAccount, sourceAccount, targetAccount, transferMccId } = yield* seedIbanBridgeTopology;
            const manual = yield* testSeedService.directTransfer({
                exchangeRate: 1,
                operatedAt: IBAN_BRIDGE_OPERATED_AT,
                sourceAccountId: bridgeAccount.id,
                sourceAmount: IBAN_BRIDGE_UAH_AMOUNT,
                sourceEntryExchangeRate: 1,
                targetAccountId: targetAccount.id,
                targetAmount: IBAN_BRIDGE_UAH_AMOUNT,
                toIban: IBAN_BRIDGE_TARGET_IBAN
            });
            const userData = yield* annotate(manual.id);
            const bridgeIncome = yield* seedIbanBridgeIncomeLeg(bridgeAccount.id, transferMccId);
            yield* seedIbanBridgeSourceExpense(sourceAccount.id, transferMccId);
            yield* seedFee(manual.id, bridgeAccount.id, PRECISION);
            yield* seedFee(bridgeIncome.id, bridgeAccount.id, 1.5 * PRECISION);

            const { consolidated } = yield* runConsolidation();
            const bridgeId = yield* fetchBridgeCanonicalId;

            expect(consolidated).toBe(1);
            expect(yield* readUserData(bridgeId)).toEqual(userData);
            expect(yield* fetchLiveFeeAmounts(bridgeId)).toEqual([1.5 * PRECISION]);
        })
    );

    it.effect('keeps the comment and tags when a merged transfer becomes an IBAN chain', () =>
        Effect.gen(function* () {
            const { bridgeAccount, sourceAccount, targetAccount, transferMccId } = yield* seedIbanBridgeTopology;
            const manual = yield* testSeedService.directTransfer({
                exchangeRate: IBAN_BRIDGE_UAH_TO_EUR_RATE,
                operatedAt: IBAN_BRIDGE_OPERATED_AT,
                sourceAccountId: sourceAccount.id,
                sourceAmount: IBAN_BRIDGE_EUR_AMOUNT,
                sourceEntryExchangeRate: IBAN_BRIDGE_UAH_TO_EUR_RATE,
                targetAccountId: targetAccount.id,
                targetAmount: IBAN_BRIDGE_UAH_AMOUNT,
                toIban: null
            });
            const userData = yield* annotate(manual.id);
            yield* seedIbanBridgeTargetIncome(targetAccount.id, transferMccId);
            yield* consolidateNewRow;
            const pairId = yield* fetchParentId(manual.id);
            yield* seedIbanBridgeLegs(bridgeAccount.id, transferMccId);

            yield* consolidateNewRow;

            const chainId = yield* fetchParentId(pairId);
            expect(chainId).toBeGreaterThan(0);
            expect(yield* readUserData(chainId)).toEqual(userData);
        })
    );

    it.effect('keeps the fee of a bank transfer next to the fee of its income from another source', () =>
        Effect.gen(function* () {
            const { accounts, balances, rows } = yield* seedRows;
            const bankTransfer = yield* rows.transfer();
            yield* testSeedService.updateTransaction(bankTransfer.id, { externalSource: ExternalSourceEnum.PRIVATBANK });
            const income = yield* rows.income();
            yield* seedFee(bankTransfer.id, accounts.income.id, 1.5 * PRECISION);
            yield* seedFee(income.id, accounts.income.id, PRECISION);

            yield* consolidateNewRow;

            expect(yield* fetchParentId(income.id)).toBeGreaterThan(0);
            expect(yield* balances).toEqual([-AMOUNT, AMOUNT - 2.5 * PRECISION]);
        })
    );

    it.effect('corrects a fee that an earlier version counted twice', () =>
        Effect.gen(function* () {
            const { accounts, balances, rows } = yield* seedRows;
            const manual = yield* rows.transfer();
            const income = yield* rows.income();
            yield* seedFee(manual.id, accounts.income.id, PRECISION);
            yield* seedFee(income.id, accounts.income.id, PRECISION);
            yield* consolidateNewRow;
            yield* seedFee(yield* fetchParentId(manual.id), accounts.income.id, PRECISION);
            yield* rebuildStoredBalances;

            yield* runConsolidation();

            expect(yield* balances).toEqual([-AMOUNT, AMOUNT - PRECISION]);
            yield* expectSecondConsolidationRunStable();
        })
    );

    it.effect('prefers the expense sent to the receiving IBAN over a closer one', () =>
        Effect.gen(function* () {
            const { fromAccount, toAccount } = yield* testSeedService.accountPair('AT001', 'AT002');
            const mccCategoryId = (yield* testQueryService.findMccByCode(IBAN_BRIDGE_TRANSFER_MCC)).id;
            const expense = (externalId: string, seconds: number, toIban: string | null) =>
                testSeedService.bankPairExpense(
                    { externalId, operatedAt: after(seconds * SECOND) },
                    { accountId: fromAccount.id, amount: AMOUNT, mccCategoryId, toIban }
                );
            const manual = yield* seedManualTransfer(fromAccount.id, toAccount.id);
            const closer = yield* expense('closer', 4, null);
            const matching = yield* expense('matching', 50, 'AT002');

            yield* consolidateNewRow;

            expect(yield* fetchParentId(matching.id)).toBe(yield* fetchParentId(manual.id));
            expect(yield* fetchParentId(closer.id)).toBe(0);
        })
    );
});
