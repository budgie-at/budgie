import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { makeTestDbLayer } from '@budgie-at/test-kit';
import {
    convertFromMicroUnits,
    Db,
    ExternalSourceEnum,
    PRECISION,
    TransactionEntityTable,
    TransactionEntryEntityTable,
    TransactionRepository,
    TransactionUpdatedByEnum
} from '@budgie/contracts';
import { TransactionService } from '@budgie/ledger';
import { describe, expect, it } from '@effect/vitest';
import { eq, isNotNull } from 'drizzle-orm';
import * as Effect from 'effect/Effect';

import { isDefined, isNotEmptyArray } from '@rnw-community/shared';

import { consolidateTransfers, fetchAccountBalance, seed, seedBankPair, testDb, TestLayer, testQueryService } from '../../harness';
import { editsOf, readsOf } from '../../harness/cloud/merge-edits';
import { expectMerged, parentIdOf } from '../../harness/consolidation/expect-merged';
import { seedTransferAccountsAt } from '../../harness/consolidation/seed-transfer-accounts-at';

const AMOUNT = 10 * PRECISION;
const MINUTE = 60_000;
const DAY = 24 * 60;
const OPERATED_AT = new Date('2027-05-20T10:00:00Z');

const at = (minutes: number) => new Date(OPERATED_AT.getTime() + minutes * MINUTE);

const deleteByUser = (id: number) => Effect.flatMap(TransactionService, service => service.deleteById(id));

const moveByUser = Effect.fnUntraced(function* (id: number, place: { readonly accountId?: number; readonly minutes?: number }) {
    const [{ entries, operatedAt, toAccountId }] = yield* (yield* TransactionRepository).findByIds([id]);
    const accountId = place.accountId ?? toAccountId;

    yield* (yield* TransactionService).updateById(id, {
        operatedAt: isDefined(place.minutes) ? at(place.minutes) : operatedAt,
        toAccountId: accountId,
        entries: entries.map(entry => ({
            ...entry,
            accountId: accountId ?? entry.accountId,
            amount: convertFromMicroUnits(entry.amount)
        })),
        tagIds: []
    });
});

const markers = Effect.map(testDb.select().from(TransactionEntityTable).where(isNotNull(TransactionEntityTable.importFingerprint)), rows =>
    rows.map(({ importFingerprint, operatedAt, toAccountId }) => ({ importFingerprint, operatedAt, toAccountId }))
);

const expectOneTransfer = Effect.fnUntraced(function* (incomeId: number, transferId: number, savingsId: number) {
    yield* consolidateTransfers;

    yield* expectMerged(incomeId, transferId);
    expect(yield* fetchAccountBalance(savingsId)).toBe(AMOUNT);
});

const setBank = (id: number, externalSource: ExternalSourceEnum, importedAt = OPERATED_AT) =>
    testDb.update(TransactionEntityTable).set({ externalSource, createdAt: importedAt }).where(eq(TransactionEntityTable.id, id));

const setGroceryMcc = Effect.fnUntraced(function* (id: number) {
    const mccCategoryId = (yield* testQueryService.findMccByCode('5411')).id;

    yield* testDb.update(TransactionEntryEntityTable).set({ mccCategoryId }).where(eq(TransactionEntryEntityTable.transactionId, id));
});

const seedTransfer = Effect.fnUntraced(function* (hasRefusedTransfer: boolean) {
    const seeded = yield* seedTransferAccountsAt(OPERATED_AT);

    if (hasRefusedTransfer) {
        const refused = yield* seeded.transfer('refused', 0);
        yield* testDb
            .update(TransactionEntityTable)
            .set({ updatedBy: TransactionUpdatedByEnum.USER })
            .where(eq(TransactionEntityTable.id, refused.id));
    }

    return { ...seeded, transfer: yield* seeded.transfer('transfer', 3), base: hasRefusedTransfer ? AMOUNT : 0 };
});

const moveToOtherAccount = Effect.fnUntraced(function* (id: number) {
    yield* moveByUser(id, { accountId: (yield* seed.account({ title: 'Other' })).id });
});

const REMOVALS = [
    { name: 'deleted it, with a bank ID', ownId: 'own', balance: 2 * AMOUNT, remove: deleteByUser },
    { name: 'deleted it, without a bank ID', ownId: null, balance: 2 * AMOUNT, remove: deleteByUser },
    { name: 'moved it to another account', ownId: 'own', balance: 2 * AMOUNT, remove: moveToOtherAccount },
    { name: 'moved it to another day', ownId: 'own', balance: 3 * AMOUNT, remove: (id: number) => moveByUser(id, { minutes: 3 - DAY }) }
];

describe('consolidation/removed-transfer-income', () => {
    it.effect.each(
        REMOVALS.flatMap(removal => [
            { ...removal, situation: 'alone', hasRefusedTransfer: false },
            { ...removal, situation: 'refused', hasRefusedTransfer: true }
        ])
    )('$situation: keeps another income after the user $name', ({ balance, hasRefusedTransfer, ownId, remove }) =>
        Effect.gen(function* () {
            const { base, income, savings, transfer } = yield* seedTransfer(hasRefusedTransfer);
            yield* remove((yield* income(ownId, 3)).id);
            const other = yield* income('other', 1);

            yield* consolidateTransfers;

            expect(yield* fetchAccountBalance(savings.id)).toBe(balance + base);
            expect([yield* parentIdOf(transfer.id), yield* parentIdOf(other.id)]).toEqual([null, null]);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('merges the deleted income once the bank delivers it again with the same ID', () =>
        Effect.gen(function* () {
            const { income, savings, transfer } = yield* seedTransfer(false);
            yield* deleteByUser((yield* income('own', 3)).id);
            const deliveredAgain = yield* income('own', 3);

            yield* consolidateTransfers;

            yield* expectMerged(deliveredAgain.id, transfer.id);
            expect(yield* fetchAccountBalance(savings.id)).toBe(AMOUNT);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('merges the twin that an account merge kept when it removed the duplicate income', () =>
        Effect.gen(function* () {
            const { income, savings, transfer } = yield* seedTransfer(false);
            const duplicate = yield* income('duplicate', 3);
            const twin = yield* income('twin', 1);
            yield* (yield* TransactionService).deleteImportedDuplicateById(duplicate.id);

            yield* consolidateTransfers;

            yield* expectMerged(twin.id, transfer.id);
            expect(yield* fetchAccountBalance(savings.id)).toBe(AMOUNT);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('merges the twin that was there when the user deleted the duplicate', () =>
        Effect.gen(function* () {
            const { income, savings, transfer } = yield* seedTransfer(false);
            const duplicate = yield* income('duplicate', 3);
            const twin = yield* income('twin', 60);
            yield* deleteByUser(duplicate.id);

            yield* consolidateTransfers;

            yield* expectMerged(twin.id, transfer.id);
            expect(yield* fetchAccountBalance(savings.id)).toBe(AMOUNT);
            expect(yield* markers).toEqual([]);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect.each([
        { name: 'a shop income', change: setGroceryMcc },
        { name: 'an income of another bank', change: (id: number) => setBank(id, ExternalSourceEnum.PRIVATBANK) }
    ])('remembers the removal although $name of the same amount is near', ({ change }) =>
        Effect.gen(function* () {
            const { income, savings } = yield* seedTransfer(false);
            const own = yield* income('own', 3);
            yield* change((yield* income('unrelated', 180)).id);
            yield* deleteByUser(own.id);
            yield* income('other', 1);

            yield* consolidateTransfers;

            expect(yield* fetchAccountBalance(savings.id)).toBe(3 * AMOUNT);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect.each([
        { name: 'keeps the other PrivatBank income', bank: ExternalSourceEnum.PRIVATBANK, importedAt: OPERATED_AT, balance: 2 * AMOUNT },
        {
            name: 'merges when the removed PrivatBank income could come back one hour later',
            bank: ExternalSourceEnum.PRIVATBANK,
            importedAt: new Date('2026-06-05T00:00:00Z'),
            balance: AMOUNT
        },
        {
            name: 'merges when the bank reports only a day',
            bank: ExternalSourceEnum.ENABLE_BANKING,
            importedAt: OPERATED_AT,
            balance: AMOUNT
        },
        { name: 'merges after a hand-typed income was deleted', bank: ExternalSourceEnum.MANUAL, importedAt: OPERATED_AT, balance: AMOUNT }
    ])('$name', ({ balance, bank, importedAt }) =>
        Effect.gen(function* () {
            const { income, savings } = yield* seedTransfer(false);
            const own = yield* income('own', 3);
            yield* setBank(own.id, bank, importedAt);
            yield* deleteByUser(own.id);
            yield* setBank((yield* income('other', 63)).id, bank);

            yield* consolidateTransfers;

            expect(yield* fetchAccountBalance(savings.id)).toBe(balance);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('merges the income another bank delivers for the deleted one', () =>
        Effect.gen(function* () {
            const { income, savings } = yield* seedTransfer(false);
            yield* deleteByUser((yield* income('own', 3)).id);
            yield* setBank((yield* income('other', 1)).id, ExternalSourceEnum.PRIVATBANK);

            yield* consolidateTransfers;

            expect(yield* fetchAccountBalance(savings.id)).toBe(AMOUNT);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('merges the own income after a different, farther income was deleted', () =>
        Effect.gen(function* () {
            const { income, savings } = yield* seedTransfer(false);
            yield* deleteByUser((yield* income('other', 10)).id);
            yield* income('own', 4);

            yield* consolidateTransfers;

            expect(yield* fetchAccountBalance(savings.id)).toBe(AMOUNT);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('shows both when a different, nearer income was deleted, until the user deletes the visible one', () =>
        Effect.gen(function* () {
            const { income, savings } = yield* seedTransfer(false);
            yield* deleteByUser((yield* income('other', 4)).id);
            const own = yield* income('own', 1);

            yield* consolidateTransfers;
            expect(yield* fetchAccountBalance(savings.id)).toBe(2 * AMOUNT);

            yield* deleteByUser(own.id);
            yield* consolidateTransfers;
            expect(yield* fetchAccountBalance(savings.id)).toBe(AMOUNT);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('merges the income again after the user moved it back', () =>
        Effect.gen(function* () {
            const { income, savings, transfer } = yield* seedTransfer(false);
            const own = yield* income('own', 3);
            yield* moveToOtherAccount(own.id);
            expect(yield* markers).toEqual([
                { importFingerprint: `USER_REMOVED_INCOME:${AMOUNT}`, operatedAt: at(3), toAccountId: savings.id }
            ]);

            yield* moveByUser(own.id, { accountId: savings.id, minutes: 30 });
            expect(yield* markers).toEqual([]);
            yield* expectOneTransfer(own.id, transfer.id, savings.id);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('merges an income whose time the user corrected by a few hours', () =>
        Effect.gen(function* () {
            const { income, savings, transfer } = yield* seedTransfer(false);
            const own = yield* income('own', -60);
            yield* moveByUser(own.id, { minutes: 90 });

            yield* expectOneTransfer(own.id, transfer.id, savings.id);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('remembers only the place the bank gave the income when the user moves it twice', () =>
        Effect.gen(function* () {
            const { income, savings } = yield* seedTransfer(false);
            const own = yield* income('own', 3);
            yield* moveToOtherAccount(own.id);
            yield* moveToOtherAccount(own.id);
            yield* deleteByUser(own.id);

            expect((yield* markers).map(({ toAccountId }) => toAccountId)).toEqual([savings.id]);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('merges the own income of the next transfer after the income of the first one was deleted', () =>
        Effect.gen(function* () {
            const { income, savings, transfer, ...seeded } = yield* seedTransferAccountsAt(OPERATED_AT);
            const first = yield* transfer('first', 0);
            const second = yield* transfer('second', 5);
            yield* deleteByUser((yield* income('own-first', 1)).id);
            const ownSecond = yield* income('own-second', 11);

            yield* consolidateTransfers;

            expect(yield* parentIdOf(first.id)).toBe(null);
            yield* expectMerged(ownSecond.id, second.id);
            expect(yield* fetchAccountBalance(savings.id)).toBe(2 * AMOUNT);
            expect(yield* fetchAccountBalance(seeded.card.id)).toBe(-2 * AMOUNT);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('merges the own income of the next transfer after the income of a typed transfer with a bank expense was deleted', () =>
        Effect.gen(function* () {
            const { income, manualTransfer, savings, transfer } = yield* seedTransferAccountsAt(OPERATED_AT);
            yield* manualTransfer(0);
            yield* consolidateTransfers;
            const second = yield* transfer('second', 5);
            yield* deleteByUser((yield* income('own-first', 1)).id);
            const ownSecond = yield* income('own-second', 11);

            yield* consolidateTransfers;

            yield* expectMerged(ownSecond.id, second.id);
            expect(yield* fetchAccountBalance(savings.id)).toBe(2 * AMOUNT);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('keeps another income although a nearer transfer already holds its own', () =>
        Effect.gen(function* () {
            const { income, manualTransfer, savings, transfer } = yield* seedTransferAccountsAt(OPERATED_AT);
            yield* manualTransfer(0);
            yield* transfer('second', 5);
            yield* deleteByUser((yield* income('own-second', 2)).id);
            const ownFirst = yield* income('own-first', 0);
            yield* consolidateTransfers;
            expect(yield* parentIdOf(ownFirst.id)).not.toBe(null);
            yield* income('other', 11);

            yield* consolidateTransfers;

            expect(yield* fetchAccountBalance(savings.id)).toBe(3 * AMOUNT);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('stores nothing for an income the bank does not call a transfer', () =>
        Effect.gen(function* () {
            const { savings } = yield* seedTransferAccountsAt(OPERATED_AT);
            const groceriesMcc = yield* testQueryService.findMccByCode('5411');
            const salary = yield* seedBankPair.income(
                { externalId: 'salary', operatedAt: OPERATED_AT },
                { accountId: savings.id, amount: AMOUNT, mccCategoryId: groceriesMcc.id }
            );
            yield* deleteByUser(salary.id);

            expect(yield* markers).toEqual([]);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('keeps the other income in a restored backup', () =>
        Effect.gen(function* () {
            const backupPath = yield* Effect.acquireRelease(
                Effect.sync(() => join(mkdtempSync(join(tmpdir(), 'budgie-backup-')), 'backup.db')),
                path =>
                    Effect.sync(() => {
                        rmSync(dirname(path), { force: true, recursive: true });
                    })
            );
            const device = editsOf(testDb);
            const seconds = 180 * 86_400;

            yield* device.seed.accountPair();
            yield* device.bank('transfer', { mcc: '4829', seconds });
            yield* device.convertExpense('transfer');
            yield* device.bank('income-own', { mcc: '4829', seconds });
            yield* device.remove('income-own');
            yield* testDb.$client.unsafe(`VACUUM INTO '${backupPath}'`);

            yield* Effect.gen(function* () {
                const database = yield* Db;

                yield* editsOf(database).bank('income-other', { mcc: '4829', seconds: seconds + 60 });
                yield* editsOf(database).consolidate;
                yield* readsOf(database).expectState({ balances: [-AMOUNT, 2 * AMOUNT], merges: [] });
            }).pipe(Effect.provide(makeTestDbLayer(backupPath)));
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('hides the stored removal everywhere', () =>
        Effect.gen(function* () {
            const { income, savings } = yield* seedTransferAccountsAt(OPERATED_AT);
            yield* deleteByUser((yield* income(null, 3)).id);
            const repository = yield* TransactionRepository;

            expect(isNotEmptyArray(yield* markers)).toBe(true);
            expect(yield* repository.countAllActive).toBe(0);
            expect(yield* repository.getAllAfter(null, 10)).toEqual([]);
            expect(yield* repository.getTransactionTimeByAccountId(savings.id, 'earliest')).toBe(null);
            expect(yield* repository.findExternalSourcesByAccountId(savings.id)).toEqual([]);
            expect(yield* repository.findDeletedExternalIdsByExternalSource(ExternalSourceEnum.MONOBANK)).toEqual([]);
            expect(yield* fetchAccountBalance(savings.id)).toBe(0);
        }).pipe(Effect.provide(TestLayer))
    );
});
