import { assertStoredBalancesMatchLedger } from '@budgie-at/test-kit';
import {
    convertFromMicroUnits,
    convertToMicroUnits,
    Db,
    LanguageEnum,
    TransactionConsolidationTypeEnum,
    TransactionEntryRepository,
    TransactionEntryTypeEnum,
    TransactionRepository,
    TransactionTypeEnum,
    TransactionViewRepository,
    TransferTransactionCreateInputSchema
} from '@budgie/contracts';
import { describe, expect, it } from '@effect/vitest';
import { i18n } from '@lingui/core';
import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';
import * as Layer from 'effect/Layer';
import * as Schema from 'effect/Schema';
import * as TestClock from 'effect/testing/TestClock';

import { AccountArchiveService } from '../src/account/service/account-archive.service';
import { AccountBalanceIncrementalService } from '../src/account/service/account-balance-incremental.service';
import { TransactionService } from '../src/transaction/service/transaction.service';
import { buildTransferEntries } from '../src/transaction/utils/build-transfer-entries.util';

import { seed, TestLayer } from './ledger-test-layer';

i18n.loadAndActivate({ locale: 'en', messages: {} });

const ArchiveTestLayer = AccountArchiveService.layer.pipe(Layer.provideMerge(TestLayer));

const halves = [
    { type: TransactionTypeEnum.EXPENSE, entryType: TransactionEntryTypeEnum.CREDIT, balance: -5_000_000 },
    { type: TransactionTypeEnum.INCOME, entryType: TransactionEntryTypeEnum.DEBIT, balance: 5_000_000 }
] as const;

const transferRows = Db.query(database =>
    database.$client.unsafe(`SELECT entry.id, entry.sync_id, entry.account_id, entry.type, entry.amount, instrument.code, entry.deleted_at
        FROM transaction_entries entry
        JOIN accounts account ON account.id = entry.account_id
        JOIN instruments instrument ON instrument.id = account.instrument_id
        ORDER BY entry.id`)
);

const expectRejectedTransferUpdate = Effect.fnUntraced(function* (update: ReturnType<TransactionService['Service']['updateById']>) {
    const before = yield* transferRows;
    expect(Exit.isFailure(yield* Effect.exit(update))).toBe(true);
    expect(yield* transferRows).toEqual(before);
});

const seedTransfer = Effect.fnUntraced(function* (
    feeAccountId?: number,
    consolidationType: TransactionConsolidationTypeEnum | null = null
) {
    const database = yield* Db;
    const testSeedService = yield* seed;
    const transactionService = yield* TransactionService;
    const archiveService = yield* AccountArchiveService;
    const [euro, dollar] = yield* database.$client.unsafe<{ readonly id: number }>(
        "SELECT id FROM instruments WHERE code IN ('EUR', 'USD') ORDER BY code"
    );
    const source = yield* testSeedService.account({ instrumentId: euro.id });
    const destination = yield* testSeedService.account({ instrumentId: dollar.id });
    const transfer = { fromAccountId: source.id, toAccountId: destination.id, amount: 100 };
    const [credit, debit] = buildTransferEntries(transfer);
    const principals = [credit, { ...debit, amount: 110 }];
    const fee = { ...debit, accountId: feeAccountId ?? destination.id, type: TransactionEntryTypeEnum.FEE, amount: 2 };
    const { id, operatedAt } = yield* transactionService.createInternal({
        ...transfer,
        consolidationType,
        title: 'Currency exchange',
        comment: '',
        type: TransactionTypeEnum.TRANSFER,
        operatedAt: new Date('2026-06-01T10:00:00.000Z'),
        exchangeRate: 100 / 110,
        externalId: null,
        externalSource: null,
        updatedBy: null,
        tagIds: [],
        entries: [...principals, fee]
    });

    return { database, transfer, transactionService, archiveService, id, operatedAt, principals, fee };
});

describe('TransactionService.updateById archived transfer', () => {
    it.effect.each(['destination', 'source'])('rejects a date edit with an archived %s and preserves both amounts and the fee', side =>
        Effect.gen(function* () {
            const { database, transfer, transactionService, archiveService, id, operatedAt } = yield* seedTransfer();
            const view = yield* TransactionViewRepository;
            const original = yield* transferRows;
            const archivedId = side === 'source' ? transfer.fromAccountId : transfer.toAccountId;

            yield* archiveService.archiveById(archivedId);

            const archived = yield* transferRows;
            const visible = yield* Effect.flatMap(view.getById(id, LanguageEnum.EN), Effect.fromNullishOr);
            const visibleLeg = visible.entries.find(entry => entry.type !== TransactionEntryTypeEnum.FEE);
            const amount = convertFromMicroUnits((yield* Effect.fromNullishOr(visibleLeg)).amount);
            const fees = visible.entries.filter(entry => entry.type === TransactionEntryTypeEnum.FEE);
            const submitted = yield* Schema.decodeEffect(TransferTransactionCreateInputSchema)({
                ...visible,
                operatedAt: new Date('2026-06-02T10:00:00.000Z'),
                amount,
                exchangeRate: 1,
                tagIds: [],
                entries: [
                    ...buildTransferEntries({ ...transfer, amount }),
                    ...fees.map(fee => ({ ...fee, amount: convertFromMicroUnits(fee.amount) }))
                ]
            });

            expect(visible.entries.map(entry => entry.type)).toEqual(
                side === 'source' ? [TransactionEntryTypeEnum.DEBIT, TransactionEntryTypeEnum.FEE] : [TransactionEntryTypeEnum.CREDIT]
            );
            expect(Exit.isFailure(yield* Effect.exit(transactionService.updateById(id, submitted)))).toBe(true);
            expect(yield* transferRows).toEqual(archived);
            yield* archiveService.restoreById(archivedId);

            const stale = {
                operatedAt: submitted.operatedAt,
                entries: visible.entries.map(entry => ({ ...entry, amount: convertFromMicroUnits(entry.amount) })),
                tagIds: []
            };
            expect(Exit.isFailure(yield* Effect.exit(transactionService.updateById(id, stale)))).toBe(true);
            expect(Exit.isFailure(yield* Effect.exit(transactionService.updateById(id, submitted, stale.entries)))).toBe(true);
            expect(yield* transferRows).toEqual(original);
            expect(yield* view.getById(id, LanguageEnum.EN)).toMatchObject({ operatedAt, exchangeRate: 100 / 110 });
            expect(yield* database.$client.unsafe('SELECT account_id, amount FROM account_balances ORDER BY account_id')).toEqual([
                { account_id: transfer.fromAccountId, amount: convertToMicroUnits(-100) },
                { account_id: transfer.toAccountId, amount: convertToMicroUnits(108) }
            ]);
            yield* assertStoredBalancesMatchLedger(database);
        }).pipe(Effect.provide([ArchiveTestLayer, TransactionViewRepository.layer]), TestClock.withLive)
    );

    it.effect.each([null, TransactionConsolidationTypeEnum.TRANSFER_PAIR])(
        'preserves a third-account fee across archive, stale edits and restore with consolidation %s',
        consolidationType =>
            Effect.gen(function* () {
                const testSeedService = yield* seed;
                const feeAccount = yield* testSeedService.account();
                const { database, transfer, transactionService, archiveService, id, operatedAt, principals, fee } = yield* seedTransfer(
                    feeAccount.id,
                    consolidationType
                );
                const repository = yield* TransactionRepository;
                const original = yield* transferRows;
                const edit = { operatedAt: new Date('2026-06-02T10:00:00.000Z'), entries: principals, tagIds: [] };
                const remapped = { ...edit, entries: [...principals, { ...fee, accountId: transfer.fromAccountId }] };

                yield* archiveService.archiveById(feeAccount.id);
                const archived = yield* transferRows;
                const visible = yield* repository.getByIdWithEntries(id);
                expect(visible?.consolidationType).toBe(consolidationType);
                expect(new Set(visible?.entries.map(entry => entry.accountId))).toEqual(
                    new Set([transfer.fromAccountId, transfer.toAccountId])
                );
                expect(Exit.isFailure(yield* Effect.exit(transactionService.updateById(id, edit)))).toBe(true);
                expect(yield* transferRows).toEqual(archived);

                yield* archiveService.restoreById(feeAccount.id);
                expect(Exit.isFailure(yield* Effect.exit(transactionService.updateById(id, edit)))).toBe(true);
                expect(Exit.isFailure(yield* Effect.exit(transactionService.updateById(id, edit, principals)))).toBe(true);
                expect(Exit.isFailure(yield* Effect.exit(transactionService.updateById(id, remapped)))).toBe(true);
                expect(yield* transferRows).toEqual(original);
                expect((yield* repository.getByIdWithEntries(id))?.operatedAt).toEqual(operatedAt);

                yield* transactionService.updateById(id, { ...edit, entries: [...principals, fee] });
                expect((yield* repository.getByIdWithEntries(id))?.operatedAt).toEqual(edit.operatedAt);
                expect(yield* transferRows).toEqual(original);
                yield* assertStoredBalancesMatchLedger(database);
            }).pipe(Effect.provide(ArchiveTestLayer), TestClock.withLive)
    );

    it.effect.each(['principal correction', 'fee removal'])('rejects a stale date edit after a destination %s', change =>
        Effect.gen(function* () {
            const { database, transactionService, id, principals, fee, operatedAt } = yield* seedTransfer();
            const [credit, debit] = principals;
            const original = [...principals, fee];
            const entries = change === 'fee removal' ? principals : [credit, { ...debit, amount: 115 }, fee];
            const stale = { operatedAt: new Date('2026-06-02T10:00:00.000Z'), tagIds: [], entries: original };

            yield* transactionService.updateById(id, { tagIds: [], entries }, original);
            const before = yield* transferRows;
            expect(Exit.isFailure(yield* Effect.exit(transactionService.updateById(id, stale, original)))).toBe(true);
            expect(yield* transferRows).toEqual(before);
            expect((yield* (yield* TransactionRepository).getByIdWithEntries(id))?.operatedAt).toEqual(operatedAt);
            yield* assertStoredBalancesMatchLedger(database);
        }).pipe(Effect.provide(ArchiveTestLayer), TestClock.withLive)
    );

    it.effect('allows correcting and removing a third-account fee only when the editor saw every copy', () =>
        Effect.gen(function* () {
            const feeAccount = yield* (yield* seed).account();
            const { database, transactionService, id, principals, fee, operatedAt } = yield* seedTransfer(feeAccount.id);
            const repository = yield* TransactionRepository;
            const original = [...principals, fee];
            const repeated = [...original, fee];
            const corrected = [...principals, { ...fee, amount: 3 }];
            const edit = { tagIds: [], entries: corrected };

            yield* transactionService.updateById(id, { tagIds: [], entries: repeated }, original);
            yield* expectRejectedTransferUpdate(transactionService.updateById(id, edit, original));

            yield* transactionService.updateById(id, { tagIds: [], entries: original }, repeated);
            const singleFee = yield* transferRows;
            const stale = { operatedAt: new Date('2026-06-02T10:00:00.000Z'), tagIds: [], entries: repeated };
            expect(Exit.isFailure(yield* Effect.exit(transactionService.updateById(id, stale, repeated)))).toBe(true);
            expect(yield* transferRows).toEqual(singleFee);
            expect((yield* repository.getByIdWithEntries(id))?.operatedAt).toEqual(operatedAt);

            yield* transactionService.updateById(id, edit, original);
            const saved = yield* repository.getByIdWithEntries(id);
            expect(saved?.entries.filter(entry => entry.type === TransactionEntryTypeEnum.FEE)).toMatchObject([
                { accountId: feeAccount.id, amount: convertToMicroUnits(3) }
            ]);
            yield* transactionService.updateById(id, { tagIds: [], entries: principals }, corrected);
            expect((yield* repository.getByIdWithEntries(id))?.entries).toHaveLength(2);
            yield* assertStoredBalancesMatchLedger(database);
        }).pipe(Effect.provide(ArchiveTestLayer), TestClock.withLive)
    );

    it.effect.each(['destination', 'fee'])('rejects a newly selected %s account archived before save', role =>
        Effect.gen(function* () {
            const { database, transactionService, archiveService, id, principals, fee, transfer } = yield* seedTransfer();
            const selected = yield* (yield* seed).account();
            const [credit, debit] = principals;
            const toAccountId = role === 'destination' ? selected.id : transfer.toAccountId;
            const feeAccountId = role === 'fee' ? selected.id : fee.accountId;
            const edit = {
                tagIds: [],
                toAccountId,
                entries: [credit, { ...debit, accountId: toAccountId }, { ...fee, accountId: feeAccountId }]
            };
            const original = [...principals, fee];
            const repository = yield* TransactionRepository;

            yield* archiveService.archiveById(selected.id);
            yield* expectRejectedTransferUpdate(transactionService.updateById(id, edit, original));
            expect((yield* repository.getByIdWithEntries(id))?.toAccountId).toBe(transfer.toAccountId);

            yield* archiveService.restoreById(selected.id);
            yield* transactionService.updateById(id, edit, original);
            expect((yield* repository.getByIdWithEntries(id))?.entries.map(entry => entry.accountId)).toContain(selected.id);
            yield* assertStoredBalancesMatchLedger(database);
        }).pipe(Effect.provide(ArchiveTestLayer), TestClock.withLive)
    );

    it.effect('preserves a soft-deleted leg even when its account is still live', () =>
        Effect.gen(function* () {
            const { database, transactionService, id, transfer, principals, fee, operatedAt } = yield* seedTransfer();
            const repository = yield* TransactionRepository;
            const edit = { operatedAt: new Date('2026-06-02T10:00:00.000Z'), entries: [...principals, fee], tagIds: [] };

            yield* (yield* TransactionEntryRepository).archiveByAccountIds([transfer.fromAccountId]);
            yield* (yield* AccountBalanceIncrementalService).updateBalancesByAccountIds([transfer.fromAccountId]);
            const archived = yield* transferRows;
            expect((yield* repository.getByIdWithEntries(id))?.entries).toHaveLength(2);
            expect(Exit.isFailure(yield* Effect.exit(transactionService.updateById(id, edit)))).toBe(true);
            expect(yield* transferRows).toEqual(archived);
            expect((yield* repository.getByIdWithEntries(id))?.operatedAt).toEqual(operatedAt);
            yield* assertStoredBalancesMatchLedger(database);
        }).pipe(Effect.provide(ArchiveTestLayer), TestClock.withLive)
    );

    it.effect('checks the resulting transfer accounts while allowing explicit halves and type changes', () =>
        Effect.gen(function* () {
            const { database, transactionService, id, principals, transfer } = yield* seedTransfer();
            const [credit, debit] = principals;
            const half = { tagIds: [], entries: [credit] };
            const swapped = { fromAccountId: transfer.toAccountId, toAccountId: transfer.fromAccountId };
            const before = yield* transferRows;

            expect(
                Exit.isFailure(yield* Effect.exit(transactionService.updateById(id, { ...half, ...swapped, entries: principals })))
            ).toBe(true);
            expect(yield* transferRows).toEqual(before);
            yield* transactionService.updateById(id, { ...half, toAccountId: null });
            yield* transactionService.updateById(id, { ...half, type: TransactionTypeEnum.EXPENSE });
            const restore = { ...half, type: TransactionTypeEnum.TRANSFER, toAccountId: debit.accountId };
            expect(Exit.isFailure(yield* Effect.exit(transactionService.updateById(id, restore)))).toBe(true);
            yield* transactionService.updateById(id, { ...restore, entries: principals.map(entry => ({ ...entry, kind: undefined })) });

            const saved = yield* (yield* TransactionRepository).getByIdWithEntries(id);
            expect(saved).toMatchObject({ type: TransactionTypeEnum.TRANSFER, toAccountId: debit.accountId });
            expect(saved?.entries).toHaveLength(2);
            yield* assertStoredBalancesMatchLedger(database);
        }).pipe(Effect.provide(ArchiveTestLayer), TestClock.withLive)
    );

    it.effect('rejects a changed amount atomically until the account is restored', () =>
        Effect.gen(function* () {
            const { database, transfer, transactionService, archiveService, id, operatedAt } = yield* seedTransfer();
            const repository = yield* TransactionRepository;
            const edit = {
                operatedAt: new Date('2026-06-03T10:00:00.000Z'),
                exchangeRate: 1,
                entries: buildTransferEntries({ ...transfer, amount: 120 }),
                tagIds: []
            };

            yield* archiveService.archiveById(transfer.toAccountId);
            const before = yield* transferRows;

            expect(Exit.isFailure(yield* Effect.exit(transactionService.updateById(id, edit)))).toBe(true);
            expect(yield* transferRows).toEqual(before);
            expect((yield* repository.getByIdWithEntries(id))?.operatedAt).toEqual(operatedAt);

            yield* archiveService.restoreById(transfer.toAccountId);
            yield* transactionService.updateById(id, edit);

            const saved = yield* repository.getByIdWithEntries(id);
            expect(saved?.operatedAt).toEqual(edit.operatedAt);
            expect(saved?.entries.map(entry => entry.amount)).toEqual([convertToMicroUnits(120), convertToMicroUnits(120)]);
            yield* assertStoredBalancesMatchLedger(database);
        }).pipe(Effect.provide(ArchiveTestLayer), TestClock.withLive)
    );
});

describe('TransactionService.updateById one-sided transfer', () => {
    it.effect.each(halves)('saves every detail and keeps the missing side empty: $entryType', ({ balance, type, entryType }) =>
        Effect.gen(function* () {
            const database = yield* Db;
            const testSeedService = yield* seed;
            const transactionService = yield* TransactionService;
            const account = yield* testSeedService.account();
            const category = yield* testSeedService.category('Gifts');
            const tag = yield* testSeedService.tag('family');
            const { id, fromAccountId, toAccountId } = yield* testSeedService.manualExpense({
                accountId: account.id,
                amount: 5_000_000,
                operatedAt: new Date('2026-06-01T10:00:00.000Z'),
                type
            });
            const saved = {
                type: TransactionTypeEnum.TRANSFER,
                title: 'Pocket money',
                comment: 'For June',
                operatedAt: new Date('2026-06-02T10:00:00.000Z'),
                fromAccountId,
                toAccountId,
                exchangeRate: 40
            };

            yield* database.$client.unsafe(`UPDATE transactions SET type = 'TRANSFER', exchange_rate = 40 WHERE id = ?`, [id]);
            yield* transactionService.updateById(id, {
                ...saved,
                tagIds: [tag.id],
                entries: [{ accountId: account.id, categoryId: category.id, mccCategoryId: null, amount: 5, type: entryType }]
            });

            const stored = yield* Effect.flatMap(TransactionRepository, repository => repository.getByIdWithEntries(id));

            expect(stored).toMatchObject({
                ...saved,
                entries: [{ accountId: account.id, categoryId: category.id, amount: 5_000_000, type: entryType }]
            });
            expect(stored?.entries).toHaveLength(1);
            expect(yield* database.$client.unsafe('SELECT tag_id AS tagId FROM transaction_tags')).toEqual([{ tagId: tag.id }]);
            expect(yield* database.$client.unsafe('SELECT account_id AS accountId, amount FROM account_balances')).toEqual([
                { accountId: account.id, amount: balance }
            ]);
            yield* assertStoredBalancesMatchLedger(database);
        }).pipe(Effect.provide(TestLayer))
    );
});
