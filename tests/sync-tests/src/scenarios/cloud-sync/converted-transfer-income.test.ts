import { makeTestDbLayer, TestSeedService } from '@budgie-at/test-kit';
import { Db, PRECISION, RuleActionTypeEnum, TransactionEntryTypeEnum } from '@budgie/contracts';
import { TransactionService, TransactionTransferService } from '@budgie/ledger';
import { RuleEngineService } from '@budgie/rules';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import { bootstrapDevices, expectSettled, OPERATED_AT, refreshAndSettle, testDb } from '../../harness';
import { seedTitleRule } from '../../harness/seed/seed-title-rule';

import type { DB } from '@budgie/contracts';

const AMOUNT = 10 * PRECISION;

const idBy = (database: DB, query: string) => Effect.map(database.$client.unsafe<{ readonly id: number }>(query), ([row]) => row.id);

const accountIdOf = (database: DB, externalId: string) => idBy(database, `SELECT id FROM accounts WHERE external_id = '${externalId}'`);

const seedBankRow = Effect.fnUntraced(function* (
    database: DB,
    type: 'bankPairExpense' | 'bankPairIncome',
    accountExternalId: string,
    externalId: string,
    minutes: number
) {
    return yield* new TestSeedService(database)[type](
        { externalId, operatedAt: new Date(OPERATED_AT.getTime() + minutes * 60_000) },
        {
            accountId: yield* accountIdOf(database, accountExternalId),
            amount: AMOUNT,
            mccCategoryId: yield* idBy(database, `SELECT id FROM mcc_categories WHERE mcc = '4829'`)
        }
    );
});

const convertOnDeviceA = Effect.fnUntraced(function* (id: number, accountExternalId: string) {
    const accountId = yield* accountIdOf(testDb, accountExternalId);

    yield* Effect.flatMap(TransactionTransferService, service => service.convertToTransferAccount(id, accountId)).pipe(
        Effect.provide(TransactionTransferService.layer),
        Effect.provideService(Db, testDb)
    );
});

const convertByRuleOnDeviceA = Effect.fnUntraced(function* (id: number, accountExternalId: string) {
    const accountId = yield* accountIdOf(testDb, accountExternalId);
    yield* new TestSeedService(testDb).updateTransaction(id, { title: 'To own card' });
    const rule = yield* seedTitleRule('own card', { type: RuleActionTypeEnum.CONVERT_TO_TRANSFER, categoryId: null, accountId });

    yield* Effect.flatMap(RuleEngineService, service => service.applyRuleToMatchingTransactions(rule.id)).pipe(
        Effect.provide(RuleEngineService.layer),
        Effect.provideService(Db, testDb)
    );
});

const visibleLegsOf = (database: DB) =>
    database.$client.unsafe(
        `SELECT t.type AS transactionType, e.type, e.amount, e.external_id AS entryId
        FROM transactions t INNER JOIN transaction_entries e ON
            e.transaction_id = t.id AND e.original_transaction_id IS NULL AND e.deleted_at IS NULL
        WHERE t.deleted_at IS NULL AND t.consolidation_parent_transaction_id IS NULL ORDER BY t.type DESC, e.type`
    );

const buildLegs = (debitEntryId: string | null) => [
    { transactionType: 'TRANSFER', type: 'CREDIT', amount: AMOUNT, entryId: null },
    { transactionType: 'TRANSFER', type: 'DEBIT', amount: AMOUNT, entryId: debitEntryId },
    { transactionType: 'INCOME', type: 'DEBIT', amount: AMOUNT, entryId: 'second' }
];

describe('cloud-sync/converted-transfer-income', () => {
    it.layer(makeTestDbLayer(null), { excludeTestServices: true })('two devices', it => {
        it.effect('keeps the next real income on both devices and leaves the converted transfer unchanged on a re-sync there', () =>
            Effect.gen(function* () {
                const { deviceB, cloud } = yield* bootstrapDevices(seed => seed.accountPair('UA-FROM', 'UA-TO'));
                const converted = yield* seedBankRow(testDb, 'bankPairIncome', 'mono-to', 'converted', 0);
                yield* refreshAndSettle(deviceB, cloud);
                yield* convertOnDeviceA(converted.id, 'mono-from');
                yield* refreshAndSettle(deviceB, cloud);

                yield* seedBankRow(deviceB, 'bankPairIncome', 'mono-to', 'second', 30);
                const accountId = yield* accountIdOf(deviceB, 'mono-to');
                yield* Effect.flatMap(TransactionService, service =>
                    service.bulkUpdateImported([
                        {
                            ...converted,
                            amount: 11,
                            tagIds: [],
                            entries: [
                                {
                                    type: TransactionEntryTypeEnum.DEBIT,
                                    accountId,
                                    amount: 11,
                                    externalId: 'converted',
                                    categoryId: null,
                                    mccCategoryId: null,
                                    exchangeRate: 1,
                                    toIban: null
                                }
                            ]
                        }
                    ])
                ).pipe(Effect.provide(TransactionService.layer), Effect.provideService(Db, deviceB));
                const rounds = yield* refreshAndSettle(deviceB, cloud);

                expect(yield* visibleLegsOf(testDb)).toEqual(buildLegs('converted'));
                expect(yield* visibleLegsOf(deviceB)).toEqual(buildLegs('converted'));
                yield* expectSettled(deviceB, rounds, 4);
            })
        );

        it.effect.each([
            { name: 'by hand', convert: convertOnDeviceA },
            { name: 'by a rule', convert: convertByRuleOnDeviceA }
        ])('absorbs the matching income into an expense converted $name on both devices and keeps the next one', ({ convert }) =>
            Effect.gen(function* () {
                const { deviceB, cloud } = yield* bootstrapDevices(seed => seed.accountPair('UA-FROM', 'UA-TO'));
                const converted = yield* seedBankRow(testDb, 'bankPairExpense', 'mono-from', 'converted', 0);
                yield* convert(converted.id, 'mono-to');
                yield* refreshAndSettle(deviceB, cloud);

                yield* seedBankRow(deviceB, 'bankPairIncome', 'mono-to', 'matching', 1);
                yield* refreshAndSettle(deviceB, cloud);
                yield* seedBankRow(deviceB, 'bankPairIncome', 'mono-to', 'second', 30);
                const rounds = yield* refreshAndSettle(deviceB, cloud);

                expect(yield* visibleLegsOf(testDb)).toEqual(buildLegs(null));
                expect(yield* visibleLegsOf(deviceB)).toEqual(buildLegs(null));
                yield* expectSettled(deviceB, rounds, 4);
            })
        );
    });
});
