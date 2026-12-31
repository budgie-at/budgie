import {
    AccountTypeEnum,
    DEFAULT_TRANSACTION_FILTER,
    ExternalSourceEnum,
    PRECISION,
    TransactionEntryRepository,
    TransactionEntryTypeEnum,
    TransactionViewRepository
} from '@budgie/contracts';
import { TransferConsolidationService } from '@budgie/ledger';
import { RecurringService } from '@budgie/recurring';
import { OwnTransferRepairService, SyncRepairService } from '@budgie/sync';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Equal from 'effect/Equal';

import { seed, seedOwnMonobankTransferExpense, testDb, testQueryService, TestLayer } from '../../harness';
import { queryRows } from '../../harness/cloud/share-harness';

import type * as Layer from 'effect/Layer';

const NOW = new Date('2026-05-20T12:00:00.000Z');
const daysAgo = (days: number) => new Date(NOW.getTime() - days * 86_400_000);
const ROWS = `SELECT json_array('payment', id, type, title, deleted_at, consolidation_parent_transaction_id, consolidation_type) AS value FROM transactions
    UNION ALL SELECT json_array('entry', id, transaction_id, account_id, amount, category_id, deleted_at) FROM transaction_entries
    UNION ALL SELECT json_array('account', id, title, external_id, deleted_at) FROM accounts
    UNION ALL SELECT json_array('series', id, title) FROM recurring_series ORDER BY 1`;

const giveToFamily = (accounts = '1') =>
    Effect.forEach(
        [
            `UPDATE accounts SET sync_zone = 'partner' WHERE ${accounts}`,
            `UPDATE transactions SET sync_zone = 'partner' WHERE COALESCE(from_account_id, to_account_id) IN (SELECT id FROM accounts WHERE sync_zone = 'partner')`,
            `UPDATE transaction_entries SET sync_zone = 'partner' WHERE account_id IN (SELECT id FROM accounts WHERE sync_zone = 'partner')`
        ],
        statement => testDb.$client.unsafe(statement)
    );

const expectChange = Effect.fnUntraced(function* <A, E, R>(automation: Effect.Effect<A, E, R>, isExpected: boolean) {
    const before = yield* queryRows(testDb, ROWS);

    yield* automation;

    const after = yield* queryRows(testDb, ROWS);

    expect(Equal.equals(after, before)).toBe(!isExpected);
});

const seedTransferPair = Effect.flatMap(testQueryService.findMccByCode('4829'), mcc => seed.amountTransferPair(5 * PRECISION, mcc.id, NOW));

const seedOwnTransfer = Effect.gen(function* () {
    const { target } = yield* seedOwnMonobankTransferExpense(NOW);
    const income = yield* seed.bankPairIncome({ externalId: 'in', operatedAt: NOW }, { accountId: target.id, amount: 50 * PRECISION });

    yield* seed.updateTransaction(income.id, { externalSource: ExternalSourceEnum.MONOBANK });
});

const seedSubscription = Effect.gen(function* () {
    const account = yield* seed.account();

    yield* Effect.forEach([95, 65, 35, 5], days =>
        seed.manualExpense({ accountId: account.id, amount: 12 * PRECISION, operatedAt: daysAgo(days), title: 'NETFLIX' })
    );
});

const seedCard = (payment: string) =>
    Effect.gen(function* () {
        const type = AccountTypeEnum.BANK_SYNC;
        const card = yield* seed.account({ title: payment, type, externalSource: ExternalSourceEnum.MONOBANK, externalId: 'card' });

        yield* seed.bankPairExpense({ externalId: payment, operatedAt: NOW }, { accountId: card.id, amount: PRECISION });
    });

const seedArchivedCard = Effect.gen(function* () {
    yield* seedCard('old');
    yield* testDb.$client.unsafe('UPDATE accounts SET deleted_at = 5');
    yield* seedCard('new');
});

const duplicates = Effect.flatMap(SyncRepairService, service => service.removeDuplicates());

describe('cloud-sync/automation and the payments of the family', () => {
    const changesOnlyMine = <A, E, A2, E2>(
        name: string,
        seedRows: Effect.Effect<A, E, Layer.Success<typeof TestLayer>>,
        automation: Effect.Effect<A2, E2, Layer.Success<typeof TestLayer>>
    ) => {
        it.effect.each([true, false])(`${name}: my rows change: %s`, isMine =>
            Effect.gen(function* () {
                yield* seedRows;
                yield* isMine ? Effect.void : giveToFamily();
                yield* expectChange(automation, isMine);
            }).pipe(Effect.provide(TestLayer))
        );
    };

    changesOnlyMine(
        'transfers',
        seedTransferPair,
        Effect.flatMap(TransferConsolidationService, service => service.consolidate(null))
    );
    changesOnlyMine(
        'own transfers',
        seedOwnTransfer,
        Effect.flatMap(OwnTransferRepairService, service => service.repair())
    );
    changesOnlyMine(
        'recurring payments',
        seedSubscription,
        Effect.flatMap(RecurringService, service => service.detect(NOW))
    );
    changesOnlyMine('archived cards', seedArchivedCard, duplicates);

    it.effect('my archived card is not merged into the same card of the family', () =>
        Effect.gen(function* () {
            yield* seedArchivedCard;
            yield* giveToFamily('deleted_at IS NULL');
            yield* expectChange(duplicates, false);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect.each([true, false])('only my payments wait for a category: %s', isMine =>
        Effect.gen(function* () {
            const account = yield* seed.account();

            yield* seed.manualExpense({ accountId: account.id, amount: PRECISION, operatedAt: NOW });
            yield* isMine ? Effect.void : giveToFamily();

            const repository = yield* TransactionViewRepository;

            expect(yield* repository.countUncategorized(DEFAULT_TRANSACTION_FILTER)).toEqual([{ income: 0, expense: isMine ? 1 : 0 }]);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect.each([true, false])('money moves only on my accounts: %s', isMine =>
        Effect.gen(function* () {
            const account = yield* seed.account();
            const { id: transactionId } = yield* seed.manualExpense({ accountId: account.id, amount: PRECISION, operatedAt: NOW });
            const entries = yield* TransactionEntryRepository;
            const input = {
                accountId: account.id,
                transactionId,
                amount: PRECISION,
                exchangeRate: 1,
                type: TransactionEntryTypeEnum.CREDIT,
                externalId: null,
                categoryId: null,
                mccCategoryId: null
            };

            yield* isMine ? Effect.void : giveToFamily();

            for (const write of [Effect.asVoid(entries.create(input)), Effect.asVoid(entries.bulkCreate([input]))]) {
                expect((yield* Effect.exit(write))._tag).toBe(isMine ? 'Success' : 'Failure');
            }
        }).pipe(Effect.provide(TestLayer))
    );
});
