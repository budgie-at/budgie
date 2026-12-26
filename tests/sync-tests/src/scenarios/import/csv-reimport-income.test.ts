import {
    AccountEntityTable,
    Db,
    convertToMicroUnits,
    TransactionEntityTable,
    TransactionEntryEntityTable,
    TransactionEntryTypeEnum,
    TransactionTypeEnum
} from '@budgie/contracts';
import { ExporterService, IMPORT_PRESETS, ImporterService, ImportPresetEnum } from '@budgie/import-export';
import { describe, expect, it } from '@effect/vitest';
import { eq } from 'drizzle-orm';
import * as Effect from 'effect/Effect';

import { consolidateTransfers, fetchAccountBalance, seed, seedBankPair, TestLayer, testQueryService } from '../../harness';

const AMOUNT = convertToMicroUnits(10);
const OPERATED_AT = new Date('2026-05-20T10:00:00Z');

const reimport = Effect.gen(function* () {
    const exporterService = yield* ExporterService;
    const importerService = yield* ImporterService;
    const budgiePreset = IMPORT_PRESETS[ImportPresetEnum.Budgie];
    const { rowErrors, transactions } = yield* importerService.replaceAll(budgiePreset, yield* exporterService.exportToCsv());

    expect(rowErrors).toEqual([]);
    expect(transactions.filter(transaction => transaction.type === TransactionTypeEnum.TRANSFER)).toHaveLength(1);

    const [savings] = yield* Db.query(db => db.select().from(AccountEntityTable).where(eq(AccountEntityTable.title, 'savings USD')));

    return savings;
});

const balanceAfterReimport = Effect.gen(function* () {
    const { id } = yield* reimport;
    yield* consolidateTransfers;

    return yield* fetchAccountBalance(id);
});

const at = (seconds: number) => new Date(OPERATED_AT.getTime() + seconds * 1000);

const seedMergedTransfer = Effect.gen(function* () {
    const mccCategoryId = (yield* testQueryService.findMccByCode('4829')).id;
    const card = yield* seed.account({ title: 'Card' });
    const savings = yield* seed.account({ title: 'Savings' });
    yield* seedBankPair.expense({ externalId: 'out', operatedAt: at(0) }, { accountId: card.id, amount: AMOUNT, mccCategoryId });
    yield* seedBankPair.income({ externalId: 'in', operatedAt: at(1) }, { accountId: savings.id, amount: AMOUNT, mccCategoryId });

    return { mccCategoryId, savings };
});

describe('import/csv-reimport-income', () => {
    it.effect('keeps a second real income after an export and a re-import', () =>
        Effect.gen(function* () {
            const { mccCategoryId, savings } = yield* seedMergedTransfer;
            const second = yield* seedBankPair.income(
                { externalId: 'second', operatedAt: at(3600) },
                { accountId: savings.id, amount: AMOUNT, mccCategoryId }
            );
            yield* consolidateTransfers;
            expect(yield* fetchAccountBalance(savings.id)).toBe(2 * AMOUNT);
            expect((yield* testQueryService.findTransactionById(second.id)).consolidationParentTransactionId).toBeNull();

            expect(yield* balanceAfterReimport).toBe(2 * AMOUNT);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('keeps an extra incoming entry of a transfer after an export and a re-import', () =>
        Effect.gen(function* () {
            const { mccCategoryId, savings } = yield* seedMergedTransfer;
            yield* consolidateTransfers;
            const [transfer] = yield* Db.query(db =>
                db.select().from(TransactionEntityTable).where(eq(TransactionEntityTable.type, TransactionTypeEnum.TRANSFER))
            );
            yield* Db.query(db =>
                db
                    .insert(TransactionEntryEntityTable)
                    .values({
                        transactionId: transfer.id,
                        accountId: savings.id,
                        type: TransactionEntryTypeEnum.DEBIT,
                        amount: AMOUNT,
                        exchangeRate: 1,
                        mccCategoryId
                    })
                    .returning()
            );
            yield* Db.query(db =>
                db.update(TransactionEntityTable).set({ externalId: 'out' }).where(eq(TransactionEntityTable.id, transfer.id)).returning()
            );

            expect(yield* balanceAfterReimport).toBe(2 * AMOUNT);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('absorbs a bank income that a transfer imported from CSV already contains', () =>
        Effect.gen(function* () {
            const { mccCategoryId } = yield* seedMergedTransfer;
            yield* consolidateTransfers;

            const imported = yield* reimport;
            yield* seedBankPair.income({ externalId: 'in', operatedAt: at(1) }, { accountId: imported.id, amount: AMOUNT, mccCategoryId });
            yield* consolidateTransfers;

            expect(yield* fetchAccountBalance(imported.id)).toBe(AMOUNT);
        }).pipe(Effect.provide(TestLayer))
    );
});
