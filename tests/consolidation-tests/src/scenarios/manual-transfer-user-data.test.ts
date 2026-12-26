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
import { and, eq, isNull } from 'drizzle-orm';
import * as Arr from 'effect/Array';
import * as Effect from 'effect/Effect';
import * as Order from 'effect/Order';

import { isDefined, isEmptyArray } from '@rnw-community/shared';

import { fetchLedgerBalances, fetchOwnLedgerEntries } from '../harness/consolidation-revert-audit';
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

const permute = <T>(items: readonly T[]): T[][] =>
    items.length === 0
        ? [[]]
        : items.flatMap((item, index) => permute(items.filter((_, other) => other !== index)).map(rest => [item, ...rest]));

const BRIDGE_CASES = permute(['transfer', 'sourceExpense', 'bridgeLegs', 'targetIncome'] as const).flatMap(order =>
    [0, 10].flatMap(minutesOff => (['target', 'bridge'] as const).map(addressee => ({ addressee, minutesOff, order })))
);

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

const seedBridgeRows = Effect.fnUntraced(function* (addressee: 'bridge' | 'target', minutesOff: number) {
    const { bridgeAccount, sourceAccount, targetAccount, transferMccId } = yield* seedIbanBridgeTopology;
    const manualTransfer = (minutes: number, sourceAmount = IBAN_BRIDGE_EUR_AMOUNT) =>
        testSeedService.directTransfer({
            exchangeRate: IBAN_BRIDGE_UAH_TO_EUR_RATE,
            operatedAt: new Date(IBAN_BRIDGE_OPERATED_AT.getTime() + minutes * 60 * SECOND),
            sourceAccountId: sourceAccount.id,
            sourceAmount,
            sourceEntryExchangeRate: IBAN_BRIDGE_UAH_TO_EUR_RATE,
            targetAccountId: targetAccount.id,
            targetAmount: IBAN_BRIDGE_UAH_AMOUNT,
            toIban: null
        });

    const rows = {
        bridgeLegs: () =>
            Effect.map(seedIbanBridgeLegs(bridgeAccount.id, transferMccId), ({ bridgeExpense, bridgeIncome }) => [
                bridgeExpense.id,
                bridgeIncome.id
            ]),
        sourceExpense: Effect.fnUntraced(function* () {
            const { id } = yield* seedIbanBridgeSourceExpense(
                sourceAccount.id,
                transferMccId,
                { bridge: bridgeAccount, target: targetAccount }[addressee].iban
            );
            yield* seedFee(id, sourceAccount.id, 1.5 * PRECISION);

            return [id];
        }),
        targetIncome: () => Effect.map(seedIbanBridgeTargetIncome(targetAccount.id, transferMccId), ({ id }) => [id]),
        transfer: Effect.fnUntraced(function* () {
            const { id } = yield* manualTransfer(minutesOff);
            yield* annotate(id);
            yield* seedFee(id, sourceAccount.id, PRECISION);

            return [id];
        })
    };

    return {
        arrive: (order: readonly (keyof typeof rows)[]) =>
            Effect.map(
                Effect.forEach(order, row => Effect.tap(rows[row](), () => consolidateNewRow)),
                ids => ids.flat()
            ),
        balances: fetchLedgerBalances([sourceAccount.id, bridgeAccount.id, targetAccount.id]).pipe(
            Effect.map(balances => balances.map(([, balance]) => balance))
        ),
        manualTransfer
    };
});

const fetchVisibleTransactions = testDb
    .select()
    .from(TransactionEntityTable)
    .where(and(isNull(TransactionEntityTable.consolidationParentTransactionId), isNull(TransactionEntityTable.deletedAt)));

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

    it.effect.each(BRIDGE_CASES)(
        'counts a manual transfer typed $minutesOff minutes off once when the bank sends it over the $addressee IBAN as $order',
        ({ addressee, minutesOff, order }) =>
            Effect.gen(function* () {
                const { arrive, balances } = yield* seedBridgeRows(addressee, minutesOff);
                const ids = yield* arrive(order);
                const visible = yield* fetchVisibleTransactions;

                expect(yield* balances).toEqual([-IBAN_BRIDGE_EUR_AMOUNT - 1.5 * PRECISION, 0, IBAN_BRIDGE_UAH_AMOUNT]);
                expect(visible).toHaveLength(1);
                expect(yield* readUserData(visible[0].id)).toEqual({ comment: 'For the holidays', tagIds: [expect.any(Number)] });
                yield* expectSecondConsolidationRunStable();

                yield* Effect.repeat(
                    Effect.flatMap(fetchVisibleTransactions, transactions =>
                        Effect.forEach(
                            transactions.filter(({ consolidationType }) => isDefined(consolidationType)),
                            ({ id }) => unconsolidateById(id)
                        )
                    ),
                    { until: isEmptyArray }
                );

                expect(new Set((yield* fetchVisibleTransactions).map(({ id }) => id))).toEqual(new Set(ids));
                expect(
                    Arr.sort(
                        (yield* Effect.forEach(ids, fetchOwnLedgerEntries)).flat().map(({ amount }) => amount),
                        Order.Number
                    )
                ).toEqual([
                    PRECISION,
                    1.5 * PRECISION,
                    IBAN_BRIDGE_EUR_AMOUNT,
                    IBAN_BRIDGE_EUR_AMOUNT,
                    ...Array.from({ length: 4 }, () => IBAN_BRIDGE_UAH_AMOUNT)
                ]);
            })
    );

    it.effect.each([true, false])('keeps a second real manual transfer of the same amount visible when it comes first: %s', isFirst =>
        Effect.gen(function* () {
            const { arrive, balances, manualTransfer } = yield* seedBridgeRows('target', 0);
            const bankAndFirstTransfer = ['transfer', 'bridgeLegs', 'sourceExpense', 'targetIncome'] as const;

            yield* arrive(isFirst ? [] : bankAndFirstTransfer);
            yield* manualTransfer(30);
            yield* consolidateNewRow;
            yield* arrive(isFirst ? bankAndFirstTransfer : []);

            expect(yield* balances).toEqual([-2 * IBAN_BRIDGE_EUR_AMOUNT - 1.5 * PRECISION, 0, 2 * IBAN_BRIDGE_UAH_AMOUNT]);
        })
    );

    it.effect('merges a manual transfer whose typed amount is slightly off into the bridge', () =>
        Effect.gen(function* () {
            const { arrive, balances, manualTransfer } = yield* seedBridgeRows('target', 0);
            yield* manualTransfer(0, Math.round(IBAN_BRIDGE_EUR_AMOUNT * 1.004));

            yield* arrive(['bridgeLegs', 'sourceExpense', 'targetIncome']);

            expect(yield* balances).toEqual([-IBAN_BRIDGE_EUR_AMOUNT - 1.5 * PRECISION, 0, IBAN_BRIDGE_UAH_AMOUNT]);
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
