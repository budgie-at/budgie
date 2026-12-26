import { PRECISION, TransactionConsolidationTypeEnum } from '@budgie/contracts';
import { expect, layer } from '@effect/vitest';
import { sql } from 'drizzle-orm';
import * as Effect from 'effect/Effect';

import { isDefined, isNotEmptyArray } from '@rnw-community/shared';

import { parentConsolidationSource } from '../harness/iban-bridge-topology';
import { testDb, testSeedService, unconsolidateById, TestLayer } from '../harness/test-context';

const AMOUNT = 500 * PRECISION;
const PAIR = TransactionConsolidationTypeEnum.TRANSFER_PAIR;
const CHAIN = TransactionConsolidationTypeEnum.IBAN_BRIDGE_CHAIN_TRANSFER;
const BEFORE = new Date('2026-08-31T23:59:59Z');
const AFTER = new Date('2026-09-01T00:00:00Z');

const absorbed = { INCOME: 'income', EXPENSE: 'expense', EXPENSE_IN_RECORD: 'expense-in-record' } as const;

const seedMergedTransfer = Effect.fnUntraced(function* (
    consolidationType: TransactionConsolidationTypeEnum,
    createdAt: Date,
    side: (typeof absorbed)[keyof typeof absorbed]
) {
    const { fromAccount, toAccount } = yield* testSeedService.accountPair();
    const transfer = yield* testSeedService.directTransfer({
        consolidationType,
        exchangeRate: 1,
        operatedAt: BEFORE,
        sourceAccountId: fromAccount.id,
        sourceAmount: AMOUNT,
        sourceEntryExchangeRate: 1,
        targetAccountId: toAccount.id,
        targetAmount: AMOUNT,
        toIban: null
    });
    const entry = { externalId: `source-${transfer.id}`, operatedAt: BEFORE };
    const source =
        side === absorbed.EXPENSE
            ? yield* testSeedService.bankPairExpense(entry, { accountId: fromAccount.id, amount: AMOUNT, mccCategoryId: null })
            : yield* testSeedService.bankPairIncome(entry, { accountId: toAccount.id, amount: AMOUNT, mccCategoryId: null });

    yield* parentConsolidationSource(source.id, transfer.id);
    yield* testDb.run(sql`UPDATE transactions SET created_at = ${createdAt.getTime() / 1000} WHERE id = ${transfer.id}`);

    if (side === absorbed.EXPENSE_IN_RECORD) {
        yield* testDb.run(sql`INSERT INTO sync_record (sync_zone, sync_id, record_type, payload, schema_version)
            SELECT t.sync_zone, t.sync_id, 'Transaction', json_object('encryptedFields', json_object('entries', json_array(json_object(
                'originalTransactionSyncId', 'gone', 'type', 'CREDIT', 'accountSyncId', a.sync_id)))), 1
            FROM transactions t INNER JOIN accounts a ON a.id = t.from_account_id WHERE t.id = ${transfer.id}`);
    }

    return transfer;
});

layer(TestLayer)('consolidation/retyped-transfer', it => {
    it.effect.each([
        { consolidationType: PAIR, createdAt: BEFORE, side: absorbed.INCOME, isKept: true },
        { consolidationType: CHAIN, createdAt: BEFORE, side: absorbed.INCOME, isKept: true },
        { consolidationType: PAIR, createdAt: AFTER, side: absorbed.INCOME, isKept: false },
        { consolidationType: CHAIN, createdAt: AFTER, side: absorbed.INCOME, isKept: false },
        { consolidationType: PAIR, createdAt: BEFORE, side: absorbed.EXPENSE, isKept: false },
        { consolidationType: CHAIN, createdAt: BEFORE, side: absorbed.EXPENSE, isKept: false },
        { consolidationType: PAIR, createdAt: BEFORE, side: absorbed.EXPENSE_IN_RECORD, isKept: false }
    ])(
        'unmerging a $consolidationType created at $createdAt that absorbed an $side keeps the row: $isKept',
        ({ consolidationType, createdAt, side, isKept }) =>
            Effect.gen(function* () {
                const transfer = yield* seedMergedTransfer(consolidationType, createdAt, side);

                yield* unconsolidateById(transfer.id);

                const rows = yield* testDb.$client.unsafe<{ readonly consolidationType: string | null }>(
                    'SELECT consolidation_type AS consolidationType FROM transactions WHERE id = ? AND deleted_at IS NULL',
                    [transfer.id]
                );

                expect(isNotEmptyArray(rows)).toBe(isKept);
                expect(rows.every(row => !isDefined(row.consolidationType))).toBe(true);
            })
    );
});
