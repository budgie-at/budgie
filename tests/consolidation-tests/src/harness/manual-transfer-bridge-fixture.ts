import {
    PRECISION,
    TransactionEntityTable,
    TransactionEntryEntityTable,
    TransactionEntryTypeEnum,
    TransactionTagsRepository,
    TransactionUpdatedByEnum
} from '@budgie/contracts';
import { and, eq, isNull } from 'drizzle-orm';
import * as Effect from 'effect/Effect';

import { fetchLedgerBalances, fetchOwnLedgerEntries } from './consolidation-revert-audit';
import {
    IBAN_BRIDGE_EUR_AMOUNT,
    IBAN_BRIDGE_OPERATED_AT,
    IBAN_BRIDGE_UAH_AMOUNT,
    IBAN_BRIDGE_UAH_TO_EUR_RATE,
    seedIbanBridgeLegs,
    seedIbanBridgeSourceExpense,
    seedIbanBridgeTargetIncome,
    seedIbanBridgeTopology
} from './iban-bridge-topology';
import { SECOND } from './own-transfer-fixture';
import { runConsolidation } from './run-consolidation';
import { rebuildStoredBalances, testDb, testQueryService, testSeedService } from './test-context';

export const consolidateNewRow = Effect.andThen(rebuildStoredBalances, runConsolidation());

export const seedFee = (transactionId: number, accountId: number, amount: number) =>
    testDb.insert(TransactionEntryEntityTable).values({ accountId, amount, transactionId, type: TransactionEntryTypeEnum.FEE });

export const updateTransaction = (id: number, input: Partial<typeof TransactionEntityTable.$inferInsert>) =>
    testDb.update(TransactionEntityTable).set(input).where(eq(TransactionEntityTable.id, id));

export const permute = <T>(items: readonly T[]): T[][] =>
    items.length === 0
        ? [[]]
        : items.flatMap((item, index) => permute(items.filter((_, other) => other !== index)).map(rest => [item, ...rest]));

export const readUserData = Effect.fnUntraced(function* (id: number) {
    const tags = yield* (yield* TransactionTagsRepository).findByTransactionId(id);

    return { comment: (yield* testQueryService.fetchTransactionById(id)).comment, tagIds: tags.map(tag => tag.tagId) };
});

export const annotate = Effect.fnUntraced(function* (id: number) {
    const { id: tagId } = yield* testSeedService.tag('Savings goal');
    yield* updateTransaction(id, { comment: 'For the holidays', updatedBy: TransactionUpdatedByEnum.USER });
    yield* testSeedService.transactionTag(id, tagId);

    return { comment: 'For the holidays', tagIds: [tagId] };
});

export const snapshotRows = (ids: readonly number[]) =>
    Effect.forEach(ids, id =>
        Effect.map(fetchOwnLedgerEntries(id), entries => ({
            entries: entries
                .map(({ accountId, amount, type }) => `${accountId} ${type} ${amount}`)
                .sort((left, right) => left.localeCompare(right)),
            id
        }))
    );

export const seedBridgeRows = Effect.fnUntraced(function* (addressee: 'bridge' | 'target', minutesOff: number) {
    const { bridgeAccount, sourceAccount, targetAccount, transferMccId } = yield* seedIbanBridgeTopology;
    const manualTransfer = (minutes: number, sourceAmount = IBAN_BRIDGE_EUR_AMOUNT, targetAmount = IBAN_BRIDGE_UAH_AMOUNT) =>
        testSeedService.directTransfer({
            exchangeRate: IBAN_BRIDGE_UAH_TO_EUR_RATE,
            operatedAt: new Date(IBAN_BRIDGE_OPERATED_AT.getTime() + minutes * 60 * SECOND),
            sourceAccountId: sourceAccount.id,
            sourceAmount,
            sourceEntryExchangeRate: IBAN_BRIDGE_UAH_TO_EUR_RATE,
            targetAccountId: targetAccount.id,
            targetAmount,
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
        accountIds: { source: sourceAccount.id, target: targetAccount.id },
        arrive: (order: readonly (keyof typeof rows)[]) =>
            Effect.map(
                Effect.forEach(order, row => rows[row]().pipe(Effect.flatMap(snapshotRows), Effect.tap(consolidateNewRow))),
                snapshots => snapshots.flat()
            ),
        balances: fetchLedgerBalances([sourceAccount.id, bridgeAccount.id, targetAccount.id]).pipe(
            Effect.map(balances => balances.map(([, balance]) => balance))
        ),
        manualTransfer,
        transferMccId
    };
});

export const fetchVisibleTransactions = testDb
    .select()
    .from(TransactionEntityTable)
    .where(and(isNull(TransactionEntityTable.consolidationParentTransactionId), isNull(TransactionEntityTable.deletedAt)));
