import { AccountTypeEnum, ExternalSourceEnum, TransactionEntityTable, TransactionTypeEnum } from '@budgie/contracts';
import { EnableBankingTitleRepairService } from '@budgie/sync';
import { describe, expect, it } from '@effect/vitest';
import { eq } from 'drizzle-orm';
import * as Effect from 'effect/Effect';

import { readOutboxRows, seed, testDb, TestLayer } from '../../harness';

const OPERATED_AT = new Date('2026-06-01T08:00:00.000Z');
const POS_REMITTANCE = 'POS 42,10 AT K1 26.11. 16:07 BILLA DANKT 1234 WIEN';
const MERCHANT = 'BILLA DANKT 1234 WIEN';

const seedRow = (
    accountId: number,
    input: { readonly title: string; readonly comment: string; readonly externalSource: ExternalSourceEnum }
) => seed.manualExpense({ accountId, amount: 1_000_000, operatedAt: OPERATED_AT, ...input });

const readRow = (transactionId: number) =>
    Effect.map(
        testDb.select().from(TransactionEntityTable).where(eq(TransactionEntityTable.id, transactionId)),
        ([transaction]) => transaction
    );

const readTitle = (transactionId: number) => Effect.map(readRow(transactionId), transaction => transaction.title);

const repair = Effect.flatMap(EnableBankingTitleRepairService, service => service.runOnce()).pipe(
    Effect.provide(EnableBankingTitleRepairService.layer)
);

const seedRows = Effect.gen(function* () {
    const account = yield* seed.account({ title: 'Erste', type: AccountTypeEnum.CASH, externalSource: ExternalSourceEnum.ENABLE_BANKING });
    const old = yield* seedRow(account.id, {
        title: POS_REMITTANCE,
        comment: POS_REMITTANCE,
        externalSource: ExternalSourceEnum.ENABLE_BANKING
    });
    const edited = yield* seedRow(account.id, {
        title: 'Groceries',
        comment: POS_REMITTANCE,
        externalSource: ExternalSourceEnum.ENABLE_BANKING
    });
    const nonPos = yield* seedRow(account.id, {
        title: 'SEPA transfer rent',
        comment: 'SEPA transfer rent',
        externalSource: ExternalSourceEnum.ENABLE_BANKING
    });
    const unparsable = yield* seedRow(account.id, {
        title: 'POS garbage',
        comment: 'POS garbage',
        externalSource: ExternalSourceEnum.ENABLE_BANKING
    });
    const otherSource = yield* seedRow(account.id, {
        title: POS_REMITTANCE,
        comment: POS_REMITTANCE,
        externalSource: ExternalSourceEnum.MONOBANK
    });

    const converted = yield* seedRow(account.id, {
        title: POS_REMITTANCE,
        comment: POS_REMITTANCE,
        externalSource: ExternalSourceEnum.ENABLE_BANKING
    });
    const tabSeparated = yield* seedRow(account.id, {
        title: POS_REMITTANCE.replace(' ', '\t'),
        comment: POS_REMITTANCE.replace(' ', '\t'),
        externalSource: ExternalSourceEnum.ENABLE_BANKING
    });
    const consolidatedSource = yield* seedRow(account.id, {
        title: POS_REMITTANCE,
        comment: POS_REMITTANCE,
        externalSource: ExternalSourceEnum.ENABLE_BANKING
    });

    yield* testDb
        .update(TransactionEntityTable)
        .set({ type: TransactionTypeEnum.TRANSFER, needsEmbedding: false })
        .where(eq(TransactionEntityTable.id, converted.id));
    yield* testDb
        .update(TransactionEntityTable)
        .set({ consolidationParentTransactionId: edited.id })
        .where(eq(TransactionEntityTable.id, consolidatedSource.id));
    yield* testDb.$client.unsafe('DELETE FROM sync_outbox');

    return { old, edited, nonPos, unparsable, otherSource, converted, tabSeparated, consolidatedSource };
});

describe('sync/enable-banking-title-repair', () => {
    it.effect('rewrites only untouched card remittance titles to the merchant, without the outbox', () =>
        Effect.gen(function* () {
            const rows = yield* seedRows;

            yield* repair;

            expect(yield* readTitle(rows.old.id)).toBe(MERCHANT);
            expect(yield* readTitle(rows.edited.id)).toBe('Groceries');
            expect(yield* readTitle(rows.nonPos.id)).toBe('SEPA transfer rent');
            expect(yield* readTitle(rows.unparsable.id)).toBe('POS garbage');
            expect(yield* readTitle(rows.otherSource.id)).toBe(POS_REMITTANCE);
            expect(yield* readRow(rows.converted.id)).toMatchObject({ title: MERCHANT, needsEmbedding: false });
            expect(yield* readRow(rows.old.id)).toMatchObject({ needsEmbedding: true });
            expect(yield* readTitle(rows.tabSeparated.id)).toBe(MERCHANT);
            expect(yield* readTitle(rows.consolidatedSource.id)).toBe(MERCHANT);
            expect(yield* readOutboxRows(testDb)).toEqual([]);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('is a no-op on the second run', () =>
        Effect.gen(function* () {
            const rows = yield* seedRows;

            yield* repair;
            yield* repair;

            expect(yield* readTitle(rows.old.id)).toBe(MERCHANT);
            expect(yield* readTitle(rows.unparsable.id)).toBe('POS garbage');
            expect(yield* readOutboxRows(testDb)).toEqual([]);
        }).pipe(Effect.provide(TestLayer))
    );
});
