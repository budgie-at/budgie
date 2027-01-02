import { vi } from 'bun:test';

import { buildPrimaryEntry } from '@app/transaction/utils/build-primary-entry.util';
import { TestSeedService } from '@budgie-at/test-kit';
import {
    CloudSyncSessionState,
    CloudSyncTransport,
    CloudSyncTransportError,
    HouseholdMembershipService,
    HouseholdShareService,
    ICloudErrorCode,
    ICloudSyncScope,
    ICloudZoneChangeReason,
    SYNC_RECORD_SCHEMA_VERSION,
    SyncApplyService,
    SyncRestoreReconciliationService,
    SyncUploadService
} from '@budgie/cloud-sync';
import {
    BudgetCategoryLimitEntityTable,
    HOUSEHOLD_SYNC_ZONE,
    MOVED_ENTRIES_SYNC_ZONE,
    PERSONAL_SYNC_ZONE,
    PRECISION,
    RuleActionTypeEnum,
    SyncZoneRoleEnum,
    TransactionEntryTypeEnum
} from '@budgie/contracts';
import { TransactionService } from '@budgie/ledger';
import { describe, expect } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Schema from 'effect/Schema';

import { isDefined } from '@rnw-community/shared';

import {
    expectLedgers,
    expectNoRejections,
    FakeCloudTransport,
    GROCERIES_ID,
    makeSyncServiceContext,
    onShareDevice,
    OPERATED_AT,
    pullHousehold,
    pullZones,
    shareAccount,
    shareDevices,
    startHousehold,
    syncService,
    testDb,
    uploadDevice
} from '../../harness';
import { AMOUNT, EDITED_AMOUNT, editsOf, readsOf } from '../../harness/cloud/merge-edits';
import { editRecord, openRecord } from '../../harness/cloud/merge-records';
import { syncBoth } from '../../harness/cloud/share-harness';
import { startHouseholdWithMember } from '../../harness/cloud/share-tests-shared';
import { seedFamilyBudget } from '../../harness/seed/seed-family-budget';
import { seedTitleRule } from '../../harness/seed/seed-title-rule';

import type { FakeCloudDeliveryOptionsInterface } from '../../harness/cloud/fake-cloud-delivery-options.interface';
import type { SyncApplyBatchInterface } from '@budgie/cloud-sync';
import type { Db } from '@budgie/contracts';

type Edits = ReturnType<typeof editsOf>;
type Step = (device: Edits, database?: typeof testDb) => Effect.Effect<unknown, unknown, Db>;

interface RowInterface {
    readonly zones: readonly string[];
    readonly delivery: FakeCloudDeliveryOptionsInterface;
    readonly isUploadedFirst: boolean;
}

interface CaseInterface {
    readonly seed: Step;
    readonly moveBefore?: Step;
    readonly edit: Step;
    readonly otherEdit?: Step;
    readonly move: Step;
    readonly read: string;
    readonly expected: readonly string[];
    readonly balances: readonly number[];
    readonly merges?: readonly string[];
    readonly replacedAccount?: string;
    readonly isKnownGap?: (row: RowInterface) => boolean;
    readonly countWaiting?: (row: RowInterface, isOnTablet: boolean) => number;
}

const encodeJson = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));
const LUNCH = 'tx-expense';
const HELD_EDITS = `sync_record WHERE sync_zone = '${MOVED_ENTRIES_SYNC_ZONE}'`;
const CUSTOM = `UPDATE transaction_entries SET category_source = 'USER', category_id = (SELECT id FROM categories WHERE title = 'Custom')`;
const TAG_LUNCH = `INSERT INTO transaction_tags (sync_id, transaction_id, tag_id) SELECT 'link-' || g.sync_id, t.id, g.id FROM transactions t, tags g WHERE g.title = ?`;
const moveEntry = (device: Edits, type: 'CREDIT' | 'DEBIT', externalId: string) =>
    Effect.flatMap(device.accountId(externalId), accountId =>
        Effect.andThen(
            device.run(
                `UPDATE transactions SET ${type === 'CREDIT' ? 'from_account_id' : 'to_account_id'} = ?, updated_by = 'user'`,
                accountId
            ),
            device.edit('UPDATE transaction_entries SET account_id = ? WHERE type = ?', accountId, type)
        )
    );
const TRANSACTIONS = `SELECT CASE WHEN t.deleted_at IS NULL THEN '' ELSE 'deleted ' END || t.title || ' ' || t.sync_zone || COALESCE((
        SELECT group_concat(' ' || (e.amount / 1000000) || ' ' || COALESCE(c.title, '-'), '' ORDER BY e.amount) FROM transaction_entries e
        LEFT JOIN categories c ON c.id = e.category_id WHERE e.transaction_id = t.id), '') AS value FROM transactions t ORDER BY 1`;

const ACCOUNTS_WITH_MONEY = `SELECT a.external_id AS value FROM account_balances b INNER JOIN accounts a ON a.id = b.account_id
        WHERE b.amount <> 0 ORDER BY 1`;

const run =
    (text: string): Step =>
    device =>
        device.run(text);
const rename = run(`UPDATE transactions SET title = 'Edited offline'`);
const share =
    (...accounts: readonly string[]): Step =>
    (device, database = testDb) =>
        Effect.forEach(accounts, name => Effect.flatMap(device.accountId(name), id => shareAccount(database, id)));
const unshare =
    (database: typeof testDb, account?: string): Step =>
    device =>
        Effect.flatMap(device.accountId(account), id =>
            onShareDevice(
                database,
                Effect.flatMap(HouseholdShareService, service => service.unshareAccount(id))
            )
        );
const seedLunch: Step = phone => Effect.andThen(phone.bank(LUNCH), phone.run(`UPDATE transactions SET title = 'Lunch'`));
const importLunch: Step = device =>
    Effect.all([
        device.bank(LUNCH),
        device.run(`UPDATE sync_outbox SET sync_id = 'lunch' WHERE sync_id = (SELECT sync_id FROM transactions)`),
        device.run(`UPDATE transactions SET sync_id = 'lunch'`)
    ]);
const seedPair: Step = phone =>
    Effect.all([
        phone.bank(LUNCH, { mcc: '4829' }),
        phone.bank('tx-income', { mcc: '4829', seconds: 5 }),
        phone.run(`UPDATE accounts SET iban = 'UA-TO' WHERE external_id = 'mono-to'`),
        phone.run(`UPDATE transaction_entries SET to_iban = 'UA-TO' WHERE external_id = '${LUNCH}'`)
    ]);
const seedMerge: Step = phone => Effect.andThen(seedPair(phone), phone.consolidate);
const seedBudget: Step = () =>
    Effect.gen(function* () {
        const budget = yield* seedFamilyBudget;

        yield* testDb.insert(BudgetCategoryLimitEntityTable).values({ budgetId: budget.id, categoryId: GROCERIES_ID, limitAmount: 30 });
    });

const lunch = { seed: seedLunch, move: share('mono-from'), read: TRANSACTIONS };
const topUp = {
    seed: (phone: Edits) => phone.topUp,
    edit: (tablet: Edits) => tablet.editAmount('top-up'),
    read: TRANSACTIONS,
    expected: ['Top up household 7 - 7 -'],
    balances: [-EDITED_AMOUNT, EDITED_AMOUNT]
};
const replaceAccount =
    (...shared: readonly string[]): Step =>
    (device, database) =>
        Effect.andThen(device.reissue('mono-from', 'mono-new'), device.deleteAccount('mono-from')).pipe(
            Effect.andThen(share(...shared)(device, database))
        );
const splitAgainstMove = {
    seed: (phone: Edits) => Effect.andThen(phone.openAccount('mono-new'), seedLunch(phone)),
    edit: (tablet: Edits) => tablet.save(LUNCH, { amounts: [3, 7] }, 60),
    move: (phone: Edits) => phone.move(LUNCH, 'mono-new'),
    read: TRANSACTIONS,
    expected: ['Lunch personal 3 - 7 -'],
    balances: [-AMOUNT]
};
const splitBeforeMerge = (before: readonly string[], after: readonly string[]) => ({
    seed: (phone: Edits) => Effect.andThen(phone.openAccount('mono-new'), seedPair(phone)),
    moveBefore: share(...before),
    edit: (tablet: Edits) => tablet.save(LUNCH, { amounts: [3, 4] }, 60),
    move: (phone: Edits) => Effect.andThen(phone.consolidate, replaceAccount(...after)(phone)),
    read: `SELECT t.external_id || ' ' || p.consolidation_type AS value FROM transactions t
        INNER JOIN transactions p ON p.id = t.consolidation_parent_transaction_id ORDER BY 1`,
    expected: [`${LUNCH} TRANSFER_PAIR`, 'tx-income TRANSFER_PAIR'],
    balances: [-AMOUNT, AMOUNT]
});
const isUploadFirst = ({ isUploadedFirst }: RowInterface) => isUploadedFirst;
const twoCurrencies = {
    ...topUp,
    seed: (phone: Edits) =>
        Effect.andThen(
            phone.topUp,
            phone.edit(`UPDATE accounts SET instrument_id = (SELECT id FROM instruments WHERE code = 'EUR') WHERE external_id = 'mono-to'`)
        ),
    edit: run(CUSTOM),
    otherEdit: (phone: Edits) => phone.editAmount('top-up'),
    expected: ['Top up household 7 Custom 7 Custom']
};
const spareAccounts = (phone: Edits) =>
    Effect.all([
        phone.seed.account({ externalId: 'spare-a', title: 'Spare A' }),
        phone.seed.account({ externalId: 'spare-b', title: 'Spare B' })
    ]);
const shareTogether =
    (...accounts: readonly string[]): Step =>
    phone =>
        Effect.flatMap(
            Effect.forEach(accounts, name => phone.accountId(name)),
            ids =>
                onShareDevice(
                    testDb,
                    Effect.flatMap(HouseholdShareService, service => service.shareAccounts(ids))
                )
        );
const accountMoves: CaseInterface = {
    ...topUp,
    seed: phone => Effect.andThen(phone.topUp, spareAccounts(phone)),
    moveBefore: share('mono-from', 'spare-a', 'spare-b'),
    edit: tablet => moveEntry(tablet, 'DEBIT', 'spare-b'),
    otherEdit: phone => moveEntry(phone, 'CREDIT', 'spare-a'),
    move: share('mono-to'),
    read: `SELECT a.title || ' ' || e.type || ' ' || parent.title AS value FROM transaction_entries e
        INNER JOIN accounts a ON a.id = e.account_id
        INNER JOIN transactions t ON t.id = e.transaction_id
        LEFT JOIN accounts parent ON parent.id = CASE e.type WHEN 'CREDIT' THEN t.from_account_id ELSE t.to_account_id END ORDER BY 1`,
    expected: ['Spare A CREDIT Spare A', 'Spare B DEBIT Spare B'],
    replacedAccount: 'mono-to',
    balances: [-AMOUNT, AMOUNT]
};
const saveMove =
    (from: string, to: string, base: string): Step =>
    device =>
        Effect.andThen(
            device.run('UPDATE settings SET default_instrument_id = (SELECT id FROM instruments WHERE code = ?)', base),
            device.saveTransfer(from, to)
        );
const valuedMoves: CaseInterface = {
    ...accountMoves,
    seed: phone =>
        Effect.andThen(
            accountMoves.seed(phone),
            phone.edit(
                `UPDATE accounts SET instrument_id = (SELECT id FROM instruments
                    WHERE code = CASE WHEN accounts.external_id IN ('mono-to', 'spare-b') THEN 'EUR' ELSE 'USD' END)`
            )
        ),
    edit: saveMove('mono-from', 'spare-b', 'EUR'),
    otherEdit: saveMove('spare-a', 'mono-to', 'USD'),
    read: `SELECT a.title || ' ' || i.code || ' ' || COALESCE(c.title || ' ' || e.category_source, '-') AS value
        FROM transaction_entries e INNER JOIN accounts a ON a.id = e.account_id
        LEFT JOIN categories c ON c.id = e.category_id INNER JOIN instruments i ON i.id = e.base_instrument_id
        WHERE e.external_id IS NULL AND e.base_amount = e.amount AND e.base_exchange_rate = 1 ORDER BY 1`,
    expected: ['Spare A USD -', 'Spare B EUR -']
};
const convertedMoves = (hasOperation: boolean): CaseInterface => ({
    ...valuedMoves,
    seed: phone =>
        Effect.gen(function* () {
            yield* spareAccounts(phone);
            yield* phone.bank(LUNCH);
            if (hasOperation) {
                yield* phone.run('UPDATE transaction_entries SET operation_instrument_id = 2, operation_amount = ?', EDITED_AMOUNT);
            }
            yield* phone.convertExpense(LUNCH);
            yield* phone.run(
                `UPDATE transaction_entries SET provider_balance = 123, to_iban = 'UA-TO', exchange_rate = 1.25,
                mcc_category_id = (SELECT id FROM mcc_categories WHERE mcc = '4829') WHERE external_id = ?`,
                LUNCH
            );
        }),
    read: `SELECT a.title || ' ' || e.type AS value FROM transaction_entries e INNER JOIN accounts a ON a.id = e.account_id
        WHERE e.external_id IS NULL AND e.operation_amount IS NULL AND e.operation_instrument_id IS NULL AND e.provider_balance IS NULL
            AND e.to_iban IS NULL AND e.mcc_category_id IS NULL AND e.exchange_rate = 1 ORDER BY 1`,
    expected: ['Spare A CREDIT', 'Spare B DEBIT']
});
const valueEntries = run(`UPDATE transaction_entries SET base_amount = amount, base_exchange_rate = 1,
    base_instrument_id = (SELECT instrument_id FROM accounts WHERE id = transaction_entries.account_id)`);
const valuedEdit = (category: string, before: readonly number[], amounts: readonly number[]): CaseInterface => {
    const total = amounts.reduce((sum, amount) => sum + amount * PRECISION, 0);

    return {
        seed: phone =>
            Effect.all([
                splitAgainstMove.seed(phone),
                phone.save(LUNCH, { amounts: before, category }, 10),
                valueEntries(phone),
                phone.run(`UPDATE transaction_entries SET operation_instrument_id = 2, operation_amount = amount,
                    external_id = CASE WHEN id = (SELECT MIN(id) FROM transaction_entries) THEN '${LUNCH}' END`)
            ]),
        moveBefore: share('mono-from'),
        edit: tablet => Effect.andThen(tablet.save(LUNCH, { amounts }, 60), valueEntries(tablet)),
        move: replaceAccount(),
        read: `SELECT c.title || ' ' || e.amount || ' ' || e.base_amount || ' ' || SUM(e.base_amount) OVER () || ' ' ||
            COUNT(e.external_id) OVER () AS value FROM transaction_entries e
            INNER JOIN accounts a ON a.id = e.account_id INNER JOIN categories c ON c.id = e.category_id
            WHERE a.external_id = 'mono-new' AND e.sync_zone = 'personal' AND c.sync_zone = e.sync_zone AND c.deleted_at IS NULL
                AND e.base_instrument_id = a.instrument_id AND e.base_exchange_rate = 1
                AND e.operation_amount IS NULL AND e.operation_instrument_id IS NULL ORDER BY e.amount`,
        expected: amounts.map(amount => `${category} ${amount * PRECISION} ${amount * PRECISION} ${total} 1`),
        balances: [-total]
    };
};
const quickSave =
    (account: string, amounts: readonly number[], selectedCategory?: number): Step =>
    (device, database = testDb) =>
        Effect.gen(function* () {
            const accountId = yield* device.accountId(account);
            const [id] = yield* readsOf(database).column<number>('SELECT id AS value FROM transactions');
            const [currentCategory] = yield* readsOf(database).column<number>('SELECT category_id AS value FROM transaction_entries');
            const [mcc] = yield* readsOf(database).column<number>('SELECT mcc_category_id AS value FROM transaction_entries');
            const categoryId = selectedCategory ?? currentCategory;
            const mccCategoryId = amounts.length === 1 ? mcc : null;
            const entries = amounts.flatMap(amount =>
                buildPrimaryEntry(TransactionEntryTypeEnum.CREDIT, { accountId, categoryId, amount, mccCategoryId })
            );

            yield* device.onServices(
                Effect.flatMap(TransactionService, service => service.updateById(id, { fromAccountId: accountId, tagIds: [], entries }))
            );
        });
const RESTAURANTS_ID = 12;
const quickAmount = quickSave('mono-from', [7]);
const quickCategory = quickSave('mono-from', [10], RESTAURANTS_ID);
const quickSplit = quickSave('mono-from', [3, 7]);
const readBankMove = (categoryId: number, bankFields: string) =>
    `SELECT (e.amount / ${PRECISION}) || ' ' || COALESCE(m.mcc, '-') AS value FROM transaction_entries e
        INNER JOIN accounts a ON a.id = e.account_id LEFT JOIN mcc_categories m ON m.id = e.mcc_category_id
        WHERE a.external_id = 'mono-new' AND e.category_id = ${categoryId} AND e.category_source = 'USER'
            AND e.sync_zone = 'personal' AND e.deleted_at IS NULL AND ${bankFields} ORDER BY e.amount`;
const noOperation = 'e.operation_amount IS NULL AND e.operation_instrument_id IS NULL';
const readQuickMove = (categoryId: number) =>
    readBankMove(
        categoryId,
        `e.external_id IS NULL AND ${noOperation} AND e.to_iban IS NULL AND e.provider_balance IS NULL AND e.exchange_rate = 1`
    );
const readReplacement = (categoryId: number, operation: string) =>
    readBankMove(
        categoryId,
        `e.exchange_rate = 1.25 AND ${operation} AND (
            (m.mcc = '4829' AND e.external_id = '${LUNCH}' AND e.to_iban = 'UA-TO' AND e.provider_balance = 123)
            OR (e.mcc_category_id IS NULL AND e.external_id IS NULL AND e.to_iban IS NULL AND e.provider_balance IS NULL))`
    );
const quickBankMove: CaseInterface = {
    ...splitAgainstMove,
    seed: phone =>
        Effect.all([
            phone.openAccount('mono-new'),
            phone.bank(LUNCH, { mcc: '4829' }),
            phone.run(
                `UPDATE transaction_entries SET operation_instrument_id = 2, operation_amount = ?, provider_balance = 123,
                to_iban = 'UA-TO', exchange_rate = 1.25, category_id = ?, category_source = 'USER'`,
                EDITED_AMOUNT,
                GROCERIES_ID
            )
        ]),
    moveBefore: share('mono-from'),
    move: phone => Effect.andThen(quickSave('mono-new', [10])(phone), phone.deleteAccount('mono-from')),
    read: readQuickMove(GROCERIES_ID),
    expected: ['3 4829', '7 -']
};
const quickBankReplacement: CaseInterface = {
    ...quickBankMove,
    move: replaceAccount(),
    edit: quickSplit,
    read: readReplacement(GROCERIES_ID, noOperation)
};
const defaultBankMove: CaseInterface = {
    ...quickBankMove,
    seed: phone => Effect.andThen(quickBankMove.seed(phone), phone.run("UPDATE transaction_entries SET category_source = 'MCC_DEFAULT'")),
    edit: quickSplit
};
const editorMove: Step = phone => Effect.andThen(phone.save(LUNCH, { account: 'mono-new' }, 30), phone.deleteAccount('mono-from'));
const splitAfterQuickCategory: CaseInterface = {
    ...quickBankMove,
    seed: phone => Effect.andThen(quickBankMove.seed(phone), quickCategory(phone)),
    moveBefore: phone =>
        Effect.andThen(
            readsOf(testDb).expectCount(
                `transaction_entries WHERE external_id IS NULL AND operation_instrument_id = 2 AND operation_amount = ${EDITED_AMOUNT}`,
                1
            ),
            share('mono-from')(phone)
        ),
    read: readQuickMove(RESTAURANTS_ID),
    edit: quickSplit
};
const amountAfterQuickCategory: CaseInterface = {
    ...splitAfterQuickCategory,
    edit: quickAmount,
    expected: ['7 4829'],
    balances: [-EDITED_AMOUNT]
};
const movedEdits: Readonly<Record<string, CaseInterface>> = {
    'a split with matching labels created at different times': {
        ...splitAgainstMove,
        seed: phone => Effect.andThen(splitAgainstMove.seed(phone), phone.save(LUNCH, { category: 'Custom' }, 10)),
        moveBefore: phone =>
            Effect.andThen(
                share('mono-from')(phone),
                phone.run(`UPDATE categories SET created_at = created_at + 100 WHERE title = 'Custom' AND sync_zone = 'personal'`)
            ),
        move: replaceAccount(),
        expected: ['Lunch personal 3 Custom 7 Custom']
    },
    'a split during a quick form bank move': quickBankMove,
    'a quick form split during a quick form bank move': { ...quickBankMove, edit: quickSplit },
    'a quick form amount during a quick form bank move': {
        ...quickBankMove,
        edit: quickAmount,
        expected: ['7 4829'],
        balances: [-EDITED_AMOUNT]
    },
    'a quick form category during a quick form bank move': {
        ...quickBankMove,
        edit: quickCategory,
        read: readQuickMove(RESTAURANTS_ID),
        expected: ['10 4829']
    },
    'a quick form split during account replacement': quickBankReplacement,
    'a quick form amount during account replacement': {
        ...quickBankReplacement,
        edit: quickAmount,
        expected: ['7 4829'],
        balances: [-EDITED_AMOUNT]
    },
    'a quick form category during account replacement': {
        ...quickBankReplacement,
        edit: quickCategory,
        read: readReplacement(RESTAURANTS_ID, `e.operation_amount = ${EDITED_AMOUNT} AND e.operation_instrument_id = 2`),
        expected: ['10 4829']
    },
    'a quick form split during a default MCC bank move': defaultBankMove,
    'a quick form split during a RULE bank move': {
        ...defaultBankMove,
        seed: phone => Effect.andThen(quickBankMove.seed(phone), phone.run("UPDATE transaction_entries SET category_source = 'RULE'"))
    },
    'a quick form split during a manual move without MCC': {
        ...defaultBankMove,
        seed: phone =>
            Effect.all([
                splitAgainstMove.seed(phone),
                phone.run('UPDATE transactions SET external_id = NULL, external_source = NULL'),
                phone.run("UPDATE transaction_entries SET external_id = NULL, category_source = 'AI', category_id = ?", GROCERIES_ID)
            ]),
        expected: ['3 -', '7 -']
    },
    'a split during a quick move after a synced quick category': splitAfterQuickCategory,
    'an amount edit during a quick move after a synced quick category': amountAfterQuickCategory,
    'a split during an editor move after a synced quick category': { ...splitAfterQuickCategory, move: editorMove },
    'an amount edit during an editor move after a synced quick category': { ...amountAfterQuickCategory, move: editorMove },
    'an amount edit clearing quoted valuation': {
        ...splitAgainstMove,
        seed: phone =>
            Effect.andThen(
                splitAgainstMove.seed(phone),
                phone.run(
                    'UPDATE transaction_entries SET quoted_instrument_id = 2, quoted_amount = ?, quoted_unit_price = ?',
                    AMOUNT,
                    PRECISION
                )
            ),
        moveBefore: share('mono-from'),
        edit: tablet => tablet.editQuotedAmount,
        move: replaceAccount(),
        read: `SELECT (e.amount / ${PRECISION}) || '' AS value FROM transaction_entries e INNER JOIN accounts a ON a.id = e.account_id
            WHERE a.external_id = 'mono-new' AND e.quoted_instrument_id IS NULL AND e.quoted_amount IS NULL AND e.quoted_unit_price IS NULL`,
        expected: ['7'],
        balances: [-EDITED_AMOUNT]
    },
    'a split with a household-only category': {
        ...splitAgainstMove,
        moveBefore: share('mono-from'),
        edit: tablet =>
            Effect.andThen(
                tablet.run(
                    `INSERT INTO categories (title, icon, sync_zone, sync_id) VALUES ('Picnic', 'Wallet', 'household', 'household-picnic')`
                ),
                tablet.save(LUNCH, { amounts: [3, 7], category: 'Picnic' }, 60)
            ),
        move: replaceAccount(),
        read: `SELECT (e.amount / ${PRECISION}) || ' ' || c.title AS value FROM transaction_entries e INNER JOIN categories c ON c.id = e.category_id
            WHERE e.sync_zone = 'personal' AND c.sync_zone = e.sync_zone AND c.sync_id <> 'household-picnic' AND c.deleted_at IS NULL ORDER BY e.amount`,
        expected: ['3 Picnic', '7 Picnic']
    },
    'a bank move clearing operation metadata': {
        ...splitAgainstMove,
        seed: phone =>
            Effect.andThen(
                splitAgainstMove.seed(phone),
                phone.run('UPDATE transaction_entries SET operation_instrument_id = 2, operation_amount = ?', EDITED_AMOUNT)
            ),
        moveBefore: share('mono-from'),
        edit: tablet => tablet.save(LUNCH, { category: 'Custom' }, 60),
        move: editorMove,
        read: `SELECT a.external_id || ' ' || c.title AS value FROM transaction_entries e INNER JOIN categories c ON c.id = e.category_id
            INNER JOIN accounts a ON a.id = e.account_id WHERE e.operation_instrument_id IS NULL AND e.operation_amount IS NULL`,
        expected: ['mono-new Custom']
    },
    'valued amount with a default category': valuedEdit('Groceries', [10], [7]),
    'valued split with a custom category': valuedEdit('Custom', [10], [4, 6]),
    'valued split from two to three lines': valuedEdit('Custom', [4, 6], [2, 3, 5]),
    ...Object.fromEntries(
        [false, true].flatMap(isMerged =>
            [
                { name: 'amount', save: { amounts: [7] }, expected: ['7 -'], balance: -EDITED_AMOUNT },
                { name: 'split', save: { amounts: [4, 6] }, expected: ['4 -', '6 -'], balance: -AMOUNT },
                { name: 'category', save: { category: 'Custom' }, expected: ['10 Custom USER'], balance: -AMOUNT }
            ].map(({ name, save, expected, balance }): [string, CaseInterface] => [
                `offline ${name} after moving to a private account ${isMerged ? 'with' : 'without'} a merge`,
                {
                    ...splitBeforeMerge(['mono-from'], []),
                    edit: (tablet: Edits) => tablet.save(LUNCH, save, 60),
                    move: (phone: Edits) => Effect.andThen(isMerged ? phone.consolidate : Effect.void, replaceAccount()(phone)),
                    read: `SELECT a.external_id || ' ' || f.external_id || ' ' || t.sync_zone || ' ' || (e.amount / ${PRECISION}) || ' ' ||
                        COALESCE(c.title || ' ' || e.category_source, '-') AS value FROM transaction_entries e
                        INNER JOIN transactions t ON t.id = COALESCE(e.original_transaction_id, e.transaction_id)
                        INNER JOIN accounts a ON a.id = e.account_id INNER JOIN accounts f ON f.id = t.from_account_id
                        LEFT JOIN categories c ON c.id = e.category_id
                        WHERE t.external_id = '${LUNCH}' AND e.deleted_at IS NULL AND t.deleted_at IS NULL AND (e.category_id IS NULL OR (c.id IS NOT NULL AND c.deleted_at IS NULL))
                            AND e.sync_zone = t.sync_zone ORDER BY e.amount`,
                    expected: expected.map(entry => `mono-new mono-new personal ${entry}`),
                    balances: isMerged ? [-AMOUNT, AMOUNT] : [balance, AMOUNT],
                    merges: isMerged ? ['TRANSFER_PAIR'] : []
                }
            ])
        )
    )
};
const conflicts: Readonly<Record<string, CaseInterface>> = {
    'a quick form bank move with a competing MCC': {
        ...defaultBankMove,
        otherEdit: run("UPDATE transaction_entries SET mcc_category_id = (SELECT id FROM mcc_categories WHERE mcc = '5411')"),
        expected: ['10 5411']
    },
    'a move with a competing category': {
        ...splitAgainstMove,
        seed: phone => Effect.andThen(splitAgainstMove.seed(phone), phone.save(LUNCH, { category: 'Custom' }, 10)),
        moveBefore: share('mono-from'),
        otherEdit: phone => phone.save(LUNCH, { category: 'Dining' }, 30),
        move: replaceAccount(),
        expected: ['Lunch personal 10 Dining']
    },
    'a move with a competing amount': {
        ...splitAgainstMove,
        moveBefore: share('mono-from'),
        otherEdit: phone => phone.editAmount(LUNCH, EDITED_AMOUNT),
        move: replaceAccount(),
        expected: ['Lunch personal 7 -'],
        balances: [-EDITED_AMOUNT]
    },
    'a move with a different currency': {
        ...splitAgainstMove,
        seed: phone => Effect.andThen(phone.openAccount('mono-new', 'EUR'), seedLunch(phone)),
        moveBefore: share('mono-from'),
        move: replaceAccount(),
        expected: ['Lunch personal 10 -']
    }
};
const sharedEdits: Readonly<Record<string, CaseInterface>> = {
    'a private-only category moving to the household without replacing the old account': {
        ...splitAgainstMove,
        edit: tablet => tablet.save(LUNCH, { category: 'Custom' }, 60),
        move: phone => Effect.andThen(phone.move(LUNCH, 'mono-new'), share('mono-new')(phone)),
        expected: ['Lunch household 10 Custom']
    },
    'a split with a private-only category moving to the household': {
        ...splitAgainstMove,
        seed: phone =>
            Effect.andThen(
                splitAgainstMove.seed(phone),
                phone.run(`UPDATE categories SET parent_id = (SELECT id FROM categories WHERE title = 'Dining') WHERE title = 'Custom'`)
            ),
        edit: tablet => tablet.save(LUNCH, { amounts: [3, 7], category: 'Custom' }, 60),
        move: replaceAccount('mono-new'),
        read: `SELECT (e.amount / ${PRECISION}) || ' ' || c.title AS value FROM transaction_entries e
            INNER JOIN accounts a ON a.id = e.account_id INNER JOIN categories c ON c.id = e.category_id
            INNER JOIN categories parent ON parent.id = c.parent_id AND parent.title = 'Dining' AND parent.sync_zone = e.sync_zone
            WHERE a.external_id = 'mono-new' AND e.sync_zone = 'household' AND c.sync_zone = e.sync_zone AND c.deleted_at IS NULL ORDER BY e.amount`,
        expected: ['3 Custom', '7 Custom']
    },
    'a rejected split with a private-only category': {
        ...splitAgainstMove,
        edit: tablet =>
            Effect.andThen(
                tablet.save(LUNCH, { amounts: [3, 7], category: 'Custom' }, 60),
                tablet.run('UPDATE transaction_entries SET exchange_rate = 2 WHERE amount = ?', EDITED_AMOUNT)
            ),
        move: replaceAccount('mono-new'),
        expected: ['Lunch household 10 -']
    }
};
const cases: Readonly<Record<string, CaseInterface>> = {
    ...sharedEdits,
    ...movedEdits,
    ...conflicts,
    title: { ...lunch, edit: rename, expected: ['Edited offline household 10 -'], balances: [-AMOUNT] },
    amount: {
        ...lunch,
        edit: tablet => tablet.save(LUNCH, { amounts: [7] }, 60),
        expected: ['Lunch household 7 -'],
        balances: [-EDITED_AMOUNT]
    },
    split: {
        ...lunch,
        edit: tablet => tablet.save(LUNCH, { amounts: [3, 4] }, 60),
        expected: ['Lunch household 3 - 4 -'],
        balances: [-EDITED_AMOUNT]
    },
    category: {
        ...lunch,
        edit: tablet => tablet.save(LUNCH, { category: 'Custom' }, 60),
        expected: ['Lunch household 10 Custom'],
        balances: [-AMOUNT]
    },
    'amount when the account stops being shared': {
        ...lunch,
        moveBefore: share('mono-from'),
        edit: tablet => tablet.save(LUNCH, { amounts: [7] }, 60),
        move: unshare(testDb),
        expected: ['Lunch personal 7 -'],
        balances: [-EDITED_AMOUNT]
    },
    deletion: { ...lunch, edit: tablet => tablet.remove(LUNCH), expected: ['deleted Lunch household'], balances: [] },
    'amount beside a title and a category from the other device': {
        ...lunch,
        edit: tablet => tablet.save(LUNCH, { amounts: [7] }, 60),
        otherEdit: phone =>
            Effect.andThen(phone.save(LUNCH, { category: 'Custom' }, 30), phone.run(`UPDATE transactions SET title = 'Dinner'`)),
        expected: ['Dinner household 7 Custom'],
        balances: [-EDITED_AMOUNT]
    },
    'amount of a transfer between two shared accounts': { ...topUp, move: share('mono-from', 'mono-to') },
    'amount of a transfer whose first account was shared before': {
        ...topUp,
        moveBefore: share('mono-from'),
        move: share('mono-to')
    },
    'category of a half-shared transfer': {
        ...topUp,
        moveBefore: share('mono-from'),
        edit: run(CUSTOM),
        otherEdit: phone => phone.editAmount('top-up'),
        move: share('mono-to'),
        expected: ['Top up household 7 Custom 7 Custom']
    },
    'editor save of a half-shared transfer': {
        ...topUp,
        moveBefore: share('mono-from'),
        edit: tablet => tablet.save('top-up', { comment: 'Fuel' }, 60),
        otherEdit: phone => phone.editAmount('top-up'),
        move: share('mono-to'),
        read: `SELECT t.comment || ' ' || e.type || ' ' || (e.amount / 1000000) AS value FROM transaction_entries e INNER JOIN transactions t ON t.id = e.transaction_id ORDER BY 1`,
        expected: ['Fuel CREDIT 7', 'Fuel DEBIT 7']
    },
    'source of a half-shared transfer': {
        ...topUp,
        moveBefore: share('mono-from'),
        edit: tablet => tablet.edit(`UPDATE transaction_entries SET amount = ${EDITED_AMOUNT} WHERE type = 'CREDIT'`),
        move: share('mono-to'),
        expected: ['Top up household 7 - 10 -'],
        balances: [-EDITED_AMOUNT, AMOUNT]
    },
    'rule, but not its new private destination,': {
        seed: phone =>
            Effect.flatMap(phone.accountId('mono-from'), accountId =>
                seedTitleRule('Coffee', { type: RuleActionTypeEnum.CONVERT_TO_TRANSFER, accountId })
            ),
        edit: run(`UPDATE rule_actions SET account_id = (SELECT id FROM accounts WHERE external_id = 'mono-to')`),
        move: share('mono-from'),
        read: `SELECT a.external_id || ' ' || r.sync_zone AS value FROM rule_actions r INNER JOIN accounts a ON a.id = r.account_id`,
        expected: ['mono-from household'],
        balances: []
    },
    'other half than the other device edits': {
        ...topUp,
        moveBefore: share('mono-from'),
        edit: tablet => tablet.edit(`UPDATE transaction_entries SET amount = ${EDITED_AMOUNT} WHERE type = 'DEBIT'`),
        otherEdit: phone => phone.edit(`UPDATE transaction_entries SET amount = ${AMOUNT / 2} WHERE type = 'CREDIT'`),
        move: share('mono-to'),
        expected: ['Top up household 5 - 7 -'],
        balances: [-AMOUNT / 2, EDITED_AMOUNT]
    },
    'other account than the other device moves': accountMoves,
    'other account in two currencies': valuedMoves,
    'other account on a CSV transfer with blank external IDs': {
        ...valuedMoves,
        seed: phone =>
            Effect.all([
                valuedMoves.seed(phone),
                phone.run("UPDATE transactions SET external_id = '', external_source = 'CSV'"),
                phone.run("UPDATE transaction_entries SET external_id = ''")
            ])
    },
    'other account on a converted bank expense': convertedMoves(false),
    'other account on a converted FX expense': convertedMoves(true),
    'other account with a stable fee': {
        ...valuedMoves,
        seed: phone =>
            Effect.andThen(
                valuedMoves.seed(phone),
                phone.edit(
                    `INSERT INTO transaction_entries
            (sync_id, sync_zone, type, account_id, transaction_id, amount, exchange_rate)
            SELECT 'stable-fee', sync_zone, 'FEE', account_id, transaction_id, ?, 1 FROM transaction_entries WHERE type = 'CREDIT'`,
                    EDITED_AMOUNT
                )
            ),
        read: `SELECT a.title || ' ' || e.type AS value FROM transaction_entries e INNER JOIN accounts a ON a.id = e.account_id
            WHERE e.type <> 'FEE' OR (e.sync_id = 'stable-fee' AND e.amount = ${EDITED_AMOUNT}) ORDER BY 1`,
        expected: ['Spare A CREDIT', 'Spare A FEE', 'Spare B DEBIT'],
        balances: [-AMOUNT - EDITED_AMOUNT, AMOUNT]
    },
    'other account already shared in two currencies': {
        ...valuedMoves,
        moveBefore: share('mono-from', 'mono-to', 'spare-a', 'spare-b'),
        move: () => Effect.void,
        replacedAccount: undefined
    },
    'other account selected with a category in two currencies': {
        ...valuedMoves,
        edit: (tablet, database) => Effect.andThen(valuedMoves.edit(tablet, database), tablet.run(`${CUSTOM} WHERE type = 'DEBIT'`)),
        expected: ['Spare A USD -', 'Spare B EUR Custom USER']
    },
    'other account shared together': {
        ...accountMoves,
        moveBefore: () => Effect.void,
        move: shareTogether('mono-from', 'mono-to', 'spare-a', 'spare-b')
    },
    'manual category with an account move': {
        ...accountMoves,
        edit: tablet => Effect.andThen(moveEntry(tablet, 'DEBIT', 'spare-b'), tablet.run(`${CUSTOM} WHERE type = 'DEBIT'`)),
        otherEdit: rename,
        read: `SELECT a.title || ' ' || c.title || ' ' || e.category_source AS value FROM transaction_entries e
            INNER JOIN accounts a ON a.id = e.account_id INNER JOIN categories c ON c.id = e.category_id WHERE e.type = 'DEBIT'`,
        expected: ['Spare B Custom USER']
    },
    'other category than the other device sets': {
        ...topUp,
        seed: phone =>
            Effect.andThen(phone.topUp, phone.run(`UPDATE transaction_entries SET category_id = ${GROCERIES_ID} WHERE type = 'CREDIT'`)),
        moveBefore: share('mono-from'),
        edit: run(`${CUSTOM} WHERE type = 'DEBIT'`),
        otherEdit: run(
            `UPDATE transaction_entries SET category_source = 'USER', category_id = (SELECT id FROM categories WHERE title = 'Dining') WHERE type = 'CREDIT'`
        ),
        move: share('mono-to'),
        read: `SELECT e.type || ' ' || c.title || ' ' || e.category_source AS value FROM transaction_entries e INNER JOIN categories c ON c.id = e.category_id ORDER BY 1`,
        expected: ['CREDIT Dining USER', 'DEBIT Custom USER'],
        balances: [-AMOUNT, AMOUNT]
    },
    'transaction whose split parts stayed on a deleted account': {
        ...lunch,
        seed: phone => Effect.andThen(phone.openAccount('mono-new'), seedLunch(phone)),
        edit: tablet => tablet.split(LUNCH, [6, 4]),
        move: replaceAccount('mono-new'),
        expected: ['Lunch household 4 - 6 -'],
        balances: [-AMOUNT]
    },
    'transfer whose edited half stayed on a deleted account': {
        ...topUp,
        seed: phone => Effect.andThen(phone.openAccount('mono-new'), phone.topUp),
        edit: tablet => tablet.save('top-up', { amounts: [7, 7] }, 60),
        move: replaceAccount('mono-new', 'mono-to')
    },
    'split before a merge, none shared': {
        ...splitBeforeMerge([], []),
        isKnownGap: ({ delivery, isUploadedFirst }) => isUploadedFirst || (delivery.chunkSize === 1 && !isDefined(delivery.order))
    },
    'split before a merge, new shared': splitBeforeMerge([], ['mono-new']),
    'split before a merge, old shared': splitBeforeMerge(['mono-from'], []),
    'split before a merge, both old shared': { ...splitBeforeMerge(['mono-from', 'mono-to'], []), isKnownGap: isUploadFirst },
    'split before a merge, old + new shared': { ...splitBeforeMerge(['mono-from'], ['mono-new']), isKnownGap: isUploadFirst },
    'split before a merge, only shared': {
        ...splitBeforeMerge([], []),
        move: phone => Effect.andThen(phone.consolidate, share('mono-from', 'mono-to')(phone)),
        read: `SELECT e.type || ' ' || (e.amount / 1000000) AS value FROM transaction_entries e
            INNER JOIN transactions t ON t.id = e.original_transaction_id WHERE t.external_id = '${LUNCH}' ORDER BY 1`,
        expected: ['CREDIT 3', 'CREDIT 4']
    },
    'merge made before the account was replaced': {
        ...splitBeforeMerge(['mono-from'], []),
        seed: phone => Effect.andThen(phone.openAccount('mono-new'), seedMerge(phone)),
        edit: () => Effect.void,
        move: replaceAccount(),
        countWaiting: ({ zones, delivery }, isOnTablet) =>
            isOnTablet && zones[0] === HOUSEHOLD_SYNC_ZONE && !isDefined(delivery.order) ? 1 : 0
    },
    'merge of a moved expense': {
        ...splitBeforeMerge(['mono-from'], []),
        edit: tablet => tablet.consolidate,
        move: phone => phone.move(LUNCH, 'mono-new'),
        read: `SELECT t.external_id || ' ' || a.external_id AS value FROM transaction_entries e
            INNER JOIN transactions t ON t.id = e.transaction_id INNER JOIN accounts a ON a.id = e.account_id ORDER BY 1`,
        expected: [`${LUNCH} mono-new`, 'tx-income mono-to'],
        isKnownGap: isUploadFirst
    },
    'split of a moved expense, new shared': {
        ...splitAgainstMove,
        move: phone => Effect.andThen(phone.move(LUNCH, 'mono-new'), share('mono-new')(phone)),
        read: ACCOUNTS_WITH_MONEY,
        expected: ['mono-new']
    },
    'split of a moved expense, new private': { ...splitAgainstMove, moveBefore: share('mono-from') },
    'move of a merged expense': {
        ...splitBeforeMerge([], []),
        edit: replaceAccount('mono-to'),
        move: phone => Effect.andThen(phone.consolidate, share('mono-from')(phone)),
        read: ACCOUNTS_WITH_MONEY,
        expected: ['mono-from', 'mono-to'],
        isKnownGap: ({ zones, delivery, isUploadedFirst }) =>
            zones[0] === HOUSEHOLD_SYNC_ZONE && delivery.chunkSize === 1 && !isDefined(delivery.order) && !isUploadedFirst
    },
    'merge that the other device made too': {
        ...splitBeforeMerge(['mono-to'], []),
        edit: tablet =>
            Effect.andThen(tablet.consolidate, tablet.reissue('mono-to', 'mono-new')).pipe(Effect.andThen(tablet.deleteAccount('mono-to'))),
        move: phone => Effect.andThen(phone.consolidate, share('mono-from')(phone)),
        read: ACCOUNTS_WITH_MONEY,
        expected: ['mono-from', 'mono-new'],
        isKnownGap: ({ zones, delivery }) =>
            zones[0] === HOUSEHOLD_SYNC_ZONE ? delivery.order !== 'reverse' : isDefined(delivery.chunkSize)
    },
    'title before a merge, old shared': {
        ...splitBeforeMerge(['mono-from'], []),
        edit: tablet =>
            Effect.andThen(
                tablet.save(LUNCH, { amounts: [3, 4] }, 60),
                tablet.run(`UPDATE transactions SET title = 'Edited offline' WHERE external_id = '${LUNCH}'`)
            ),
        read: `SELECT title AS value FROM transactions WHERE external_id = '${LUNCH}'`,
        expected: ['Edited offline'],
        isKnownGap: ({ zones, isUploadedFirst }) => zones[0] === HOUSEHOLD_SYNC_ZONE || isUploadedFirst
    },
    'category in two currencies': { ...twoCurrencies, move: share('mono-from', 'mono-to') },
    'category in two currencies, half shared': { ...twoCurrencies, moveBefore: share('mono-from'), move: share('mono-to') },
    'tag merged into another, none shared': {
        seed: phone =>
            Effect.all([
                seedLunch(phone),
                phone.run(`INSERT INTO tags (sync_id, title) VALUES ('tag-old', 'Old'), ('tag-new', 'New')`),
                phone.run(TAG_LUNCH, 'Old')
            ]),
        edit: tablet => Effect.andThen(tablet.run(TAG_LUNCH, 'New'), tablet.run(`DELETE FROM tags WHERE title = 'Old'`)),
        move: rename,
        read: `SELECT t.title || ' ' || g.title AS value FROM transactions t
            INNER JOIN transaction_tags l ON l.transaction_id = t.id INNER JOIN tags g ON g.id = l.tag_id`,
        expected: ['Edited offline New'],
        balances: [-AMOUNT]
    },
    'main tag with a name that both devices added': {
        ...lunch,
        edit: tablet =>
            Effect.all([
                tablet.run(`INSERT INTO tags (sync_id, title, created_at) VALUES ('tablet-work', 'Work', 5), ('tablet-food', 'Food', 5)`),
                tablet.run(TAG_LUNCH, 'Food'),
                tablet.run(TAG_LUNCH, 'Work'),
                tablet.run(`UPDATE transaction_tags SET is_primary = 1 WHERE sync_id = 'link-tablet-work'`)
            ]),
        otherEdit: phone =>
            Effect.all([
                phone.run(`INSERT INTO tags (sync_id, title, created_at) VALUES ('phone-food', 'Food', 9)`),
                phone.run(TAG_LUNCH, 'Food'),
                phone.run('UPDATE transaction_tags SET is_primary = 1')
            ]),
        read: 'SELECT CAST(SUM(is_primary) AS TEXT) AS value FROM transaction_tags',
        expected: ['1'],
        balances: [-AMOUNT]
    },
    'import of the same transaction': {
        ...lunch,
        seed: () => Effect.void,
        edit: tablet => Effect.andThen(importLunch(tablet), tablet.save(LUNCH, { category: 'Custom' }, 60)),
        otherEdit: phone =>
            Effect.all([
                importLunch(phone),
                phone.save(LUNCH, { amounts: [3, 4] }, 30),
                phone.run(`UPDATE transactions SET title = 'Lunch'`)
            ]),
        expected: ['Lunch household 3 - 4 -'],
        balances: [-EDITED_AMOUNT]
    },
    'undo of a merge': {
        seed: seedMerge,
        edit: tablet => tablet.undo,
        move: share('mono-from', 'mono-to'),
        read: TRANSACTIONS,
        expected: ['EXPENSE tx-expense household 10 -', 'INCOME tx-income household 10 -'],
        balances: [-AMOUNT, AMOUNT]
    },
    'account title': {
        ...lunch,
        edit: run(`UPDATE accounts SET title = 'Edited offline' WHERE external_id = 'mono-from'`),
        otherEdit: run(`UPDATE accounts SET icon = 'Bus' WHERE external_id = 'mono-from'`),
        read: `SELECT title || ' ' || icon || ' ' || sync_zone AS value FROM accounts WHERE external_id = 'mono-from'`,
        expected: ['Edited offline Bus household'],
        balances: [-AMOUNT]
    },
    'budget name and limits': {
        seed: seedBudget,
        edit: tablet =>
            Effect.andThen(
                tablet.run(`UPDATE budgets SET name = 'Edited offline'`),
                tablet.run(
                    `INSERT INTO budget_category_limits (sync_id, budget_id, category_id, limit_amount) SELECT 'offline-limit', 1, id, 20 FROM categories WHERE title = 'Custom'`
                )
            ).pipe(Effect.andThen(tablet.run(`UPDATE budget_category_limits SET limit_amount = 40 WHERE limit_amount = 30`))),
        move: () =>
            onShareDevice(
                testDb,
                Effect.flatMap(HouseholdShareService, service => service.shareBudget(1))
            ),
        read: `SELECT b.name || ' ' || b.sync_zone || ' ' || l.limit_amount || ' ' || l.sync_zone AS value
            FROM budgets b LEFT JOIN budget_category_limits l ON l.budget_id = b.id ORDER BY 1`,
        expected: ['Edited offline household 20 household', 'Edited offline household 40 household'],
        balances: []
    }
};

const recordDelivery = Effect.gen(function* () {
    const service = yield* SyncApplyService;

    return {
        apply: (records: SyncApplyBatchInterface['records']) => service.apply({ records, deletions: [] }, true),
        complete: (zones: readonly string[]) => service.applyAwaited(zones, result => Effect.sync(() => void expectNoRejections([result]))),
        service
    };
});

const expectNoSharedPayment = (database: typeof testDb) =>
    onShareDevice(
        database,
        Effect.gen(function* () {
            const service = yield* SyncUploadService;
            const pending = yield* service.pending(100, new Set(), [HOUSEHOLD_SYNC_ZONE, PERSONAL_SYNC_ZONE], null);

            expect(pending.rejections).toEqual([]);
            expect(
                pending.saves
                    .flatMap(save => save.records)
                    .filter(record => record.zone === HOUSEHOLD_SYNC_ZONE && record.recordType.startsWith('Transaction'))
            ).toEqual([]);
        })
    );

const rows = Object.keys(cases)
    .flatMap(name =>
        [
            [PERSONAL_SYNC_ZONE, HOUSEHOLD_SYNC_ZONE],
            [HOUSEHOLD_SYNC_ZONE, PERSONAL_SYNC_ZONE]
        ].flatMap(zones =>
            ([{}, { chunkSize: 1 }, { chunkSize: 1, order: 'reverse' }] as const).flatMap(delivery =>
                [false, true].map(isUploadedFirst => ({ name, zones, delivery, isUploadedFirst }))
            )
        )
    )
    .filter(row => cases[row.name].isKnownGap?.(row) !== true);

describe('cloud-sync/editing offline while the other device of the owner shares', () => {
    shareDevices('two devices', it => {
        it.effect.each(rows)('sends the offline edit to the household: %j', row =>
            Effect.gen(function* () {
                const { moveBefore, otherEdit, ...flow } = cases[row.name];
                const { deviceB, clouds } = yield* startHousehold(SyncZoneRoleEnum.OWNER);
                const phone = { ...editsOf(testDb), ...readsOf(testDb) };
                const tablet = { ...editsOf(deviceB), ...readsOf(deviceB) };
                const pull = (database: typeof testDb, deviceId: string) =>
                    Effect.forEach(row.zones, zone =>
                        pullZones(
                            database,
                            zone === HOUSEHOLD_SYNC_ZONE ? clouds.household : clouds.personal,
                            deviceId,
                            [zone],
                            row.delivery
                        )
                    ).pipe(Effect.map(results => void expectNoRejections(results.flat())));
                const exchange = Effect.all([
                    uploadDevice(testDb, clouds),
                    pull(deviceB, 'tablet'),
                    uploadDevice(deviceB, clouds),
                    pull(testDb, 'phone')
                ]);

                clouds.personal.isStrict = true;
                clouds.household.isStrict = true;
                yield* new TestSeedService(testDb).accountPair();
                yield* Effect.forEach(['Custom', 'Dining'], title => new TestSeedService(testDb).category(title));
                yield* flow.seed(phone);
                yield* exchange;
                yield* isDefined(moveBefore) ? Effect.andThen(moveBefore(phone), exchange) : Effect.void;

                const replaced = isDefined(flow.replacedAccount)
                    ? yield* phone.column<string>(
                          `SELECT sync_id AS value FROM accounts WHERE external_id = '${flow.replacedAccount}' AND sync_zone = '${PERSONAL_SYNC_ZONE}'`
                      )
                    : [];

                if (isDefined(flow.replacedAccount)) {
                    expect(replaced).toHaveLength(1);
                    expect(yield* encodeJson(clouds.household.pull('before sharing'))).not.toContain(replaced[0]);
                }

                yield* flow.edit(tablet, deviceB);
                yield* isDefined(otherEdit) ? otherEdit(phone) : Effect.void;
                yield* flow.move(phone);
                yield* uploadDevice(testDb, clouds);
                yield* row.isUploadedFirst ? uploadDevice(deviceB, clouds) : Effect.void;
                if (row.name in movedEdits) {
                    for (const zone of row.zones) {
                        const cloud = zone === HOUSEHOLD_SYNC_ZONE ? clouds.household : clouds.personal;
                        const results = yield* pullZones(deviceB, cloud, 'tablet', [zone], row.delivery);

                        expectNoRejections(results);
                        yield* expectNoSharedPayment(deviceB);
                    }

                    yield* uploadDevice(deviceB, clouds);
                    yield* pull(testDb, 'phone');
                } else {
                    yield* exchange;
                }
                yield* exchange;

                for (const device of [tablet, phone]) {
                    expect(yield* device.column<string>(flow.read)).toEqual(flow.expected);
                    if (row.name.startsWith('split before a merge,')) {
                        yield* device.expectAmounts(LUNCH, [3 * PRECISION, 4 * PRECISION]);
                    }
                    yield* device.expectState({
                        ...(isDefined(flow.merges) && {
                            merges: [...flow.merges],
                            links: flow.merges.length === 0 ? [] : [`${LUNCH} > TRANSFER_PAIR`, 'tx-income > TRANSFER_PAIR']
                        }),
                        balances: [...flow.balances],
                        pending: flow.countWaiting?.(row, device === tablet) ?? 0,
                        outbox: [],
                        hollow: 0
                    });
                }

                const privateIds = yield* phone.column<string>(
                    `SELECT sync_id AS value FROM transactions WHERE sync_zone = '${PERSONAL_SYNC_ZONE}'`
                );
                const visible = clouds.household.pull('new member').flatMap(({ records }) => records.map(openRecord));

                if (row.name in movedEdits || row.name in sharedEdits) {
                    const privateCategories = yield* phone.column<string>(
                        `SELECT sync_id AS value FROM categories WHERE title IN ('Custom', 'Picnic', 'Dining') AND sync_zone = 'personal'`
                    );

                    if (row.name in movedEdits) {
                        expect(visible.filter(record => record.recordType === 'Transaction')).toEqual([]);
                    } else if (row.name.startsWith('a rejected split')) {
                        expect(yield* encodeJson(visible)).not.toContain('Custom');
                    }
                    expect(privateCategories.length).toBeGreaterThan(0);
                    for (const id of privateCategories) {
                        expect(yield* encodeJson(visible)).not.toContain(id);
                    }
                }

                for (const id of replaced) {
                    const transfers = visible.filter(record => record.recordType === 'Transaction');

                    expect(transfers).toHaveLength(1);
                    expect(yield* encodeJson(transfers)).not.toContain(id);
                }
                expect(visible.some(({ recordName }) => privateIds.includes(recordName))).toBe(false);
                yield* expectLedgers(testDb, deviceB);
            })
        );
    });

    shareDevices('a deleted transaction with an offline edit', it => {
        const startAccountPair = Effect.fnUntraced(function* (role: SyncZoneRoleEnum) {
            const { deviceB, clouds } = yield* startHousehold(role);
            const phone = editsOf(testDb);
            const tablet = { ...editsOf(deviceB), ...readsOf(deviceB) };

            yield* phone.seed.accountPair();

            return { deviceB, clouds, phone, tablet };
        });

        const editShared = (seed: Step, edit: Step = tablet => tablet.save(LUNCH, { amounts: [4, 6] }, 60)) =>
            Effect.gen(function* () {
                const { deviceB, clouds, phone, tablet } = yield* startAccountPair(SyncZoneRoleEnum.OWNER);

                yield* seed(phone);
                yield* syncBoth(deviceB, clouds);
                yield* share('mono-from')(phone);
                yield* syncBoth(deviceB, clouds);
                yield* edit(tablet, deviceB);

                return { deviceB, clouds, phone, tablet };
            });

        it.effect.each([
            { isHeld: false, change: 'amount', expected: [`7 ${GROCERIES_ID} USER`] },
            { isHeld: true, change: 'amount', expected: [`7 ${GROCERIES_ID} USER`] },
            { isHeld: false, change: 'source', expected: [`7 ${GROCERIES_ID} RULE`] },
            { isHeld: true, change: 'category', expected: [`7 ${RESTAURANTS_ID} MCC_DEFAULT`] },
            { isHeld: true, change: 'split', expected: [`3 ${GROCERIES_ID} USER`, `7 ${GROCERIES_ID} MCC_DEFAULT`] }
        ])('keeps the mover’s category confirmation only on the unchanged category: %j', ({ isHeld, change, expected }) =>
            Effect.gen(function* () {
                const { deviceB, clouds, phone, tablet } = yield* editShared(defaultBankMove.seed, device =>
                    change === 'split' ? splitAgainstMove.edit(device) : device.editAmount(LUNCH)
                );

                if (change === 'source') {
                    yield* tablet.run("UPDATE transaction_entries SET category_source = 'RULE'");
                }
                if (change === 'category') {
                    yield* tablet.run('UPDATE transaction_entries SET category_id = ?', RESTAURANTS_ID);
                }
                yield* defaultBankMove.move(phone);
                yield* uploadDevice(testDb, clouds);
                if (isHeld) {
                    expectNoRejections(yield* pullZones(deviceB, clouds.household, 'tablet', [HOUSEHOLD_SYNC_ZONE]));
                    yield* tablet.expectCount(HELD_EDITS, 1);
                }
                expectNoRejections(yield* pullZones(deviceB, clouds.personal, 'tablet', [PERSONAL_SYNC_ZONE]));
                expect(
                    yield* tablet.column<string>(
                        `SELECT (amount / ${PRECISION}) || ' ' || category_id || ' ' || category_source AS value
                        FROM transaction_entries WHERE sync_zone = 'personal' ORDER BY amount`
                    )
                ).toEqual(expected);
            })
        );

        const holdSharedSplit = Effect.gen(function* () {
            const { deviceB, clouds, phone, tablet } = yield* editShared(splitAgainstMove.seed);

            yield* replaceAccount()(phone);
            yield* uploadDevice(testDb, clouds);
            expectNoRejections(yield* pullZones(deviceB, clouds.household, 'tablet', [HOUSEHOLD_SYNC_ZONE]));
            yield* tablet.expectCount(HELD_EDITS, 1);

            return { deviceB, clouds, tablet };
        });

        it.effect.each(['keep', 'drop', 'personal'])('clears only held edits on zone loss: %s', mode =>
            Effect.gen(function* () {
                const { deviceB, clouds, tablet } = yield* holdSharedSplit;

                yield* tablet.run(
                    "INSERT INTO sync_outbox (sync_zone, sync_id, record_type, operation) VALUES ('personal', 'sentinel', 'Tag', 'DELETE')"
                );
                yield* tablet.run(
                    `INSERT INTO sync_pending (sync_zone, sync_id, record_type, missing_record_type, missing_sync_id, payload)
                    VALUES ('personal', 'sentinel', 'Transaction', 'accounts', 'absent', '{}')`
                );
                yield* makeSyncServiceContext(deviceB).run(
                    Effect.gen(function* () {
                        const state = yield* CloudSyncSessionState;
                        const service = yield* syncService;
                        const membership = yield* HouseholdMembershipService;

                        yield* state.refreshZones();
                        yield* tablet.expectCount(HELD_EDITS, 1);
                        if (mode === 'personal') {
                            yield* service.handleZoneChange({
                                scope: ICloudSyncScope.PRIVATE,
                                deleted: [{ zoneName: 'Personal', ownerName: '__defaultOwner__', reason: ICloudZoneChangeReason.DELETED }],
                                modified: []
                            });
                        } else {
                            yield* mode === 'keep' ? membership.keepPersonalCopy() : membership.dropHouseholdData();
                        }
                    })
                );
                yield* tablet.expectCount(HELD_EDITS, 0);
                for (const table of ['sync_outbox', 'sync_pending']) {
                    yield* tablet.expectCount(`${table} WHERE sync_zone = 'personal' AND sync_id = 'sentinel'`, 1);
                }
                expectNoRejections(yield* pullZones(deviceB, clouds.personal, 'tablet', [PERSONAL_SYNC_ZONE]));
                yield* tablet.expectAmounts(LUNCH, [AMOUNT]);
            })
        );

        const deleteSourceAccount = Effect.fnUntraced(function* (deviceB: typeof testDb, zone: string) {
            const [recordName] = yield* readsOf(deviceB).column<string>(
                "SELECT sync_id AS value FROM accounts WHERE external_id = 'mono-from'"
            );
            const deletions = [{ recordType: 'Account', recordName, zone }];
            const result = yield* onShareDevice(
                deviceB,
                Effect.flatMap(SyncApplyService, service => service.apply({ records: [], deletions }, true))
            );

            expectNoRejections([result]);
        });

        const holdPrivateSplit = (household: 'removed' | 'absent' | 'participant', delayAccount = false) =>
            Effect.gen(function* () {
                const role = household === 'participant' ? SyncZoneRoleEnum.PARTICIPANT : SyncZoneRoleEnum.OWNER;
                const { deviceB, clouds, phone, tablet } = yield* startAccountPair(role);

                yield* delayAccount ? seedLunch(phone) : splitAgainstMove.seed(phone);
                yield* syncBoth(deviceB, clouds);
                if (delayAccount) {
                    yield* phone.openAccount('mono-new');
                }
                if (household === 'absent') {
                    yield* tablet.run("DELETE FROM sync_zone_registry WHERE zone_label = 'household'");
                }
                yield* splitAgainstMove.edit(tablet);
                yield* deleteSourceAccount(deviceB, PERSONAL_SYNC_ZONE);
                if (household !== 'absent') {
                    yield* onShareDevice(
                        deviceB,
                        Effect.flatMap(recordDelivery, ({ complete }) => complete([HOUSEHOLD_SYNC_ZONE]))
                    );
                    yield* tablet.expectCount(`${HELD_EDITS} AND json_extract(payload, '$.awaited') = 1`, 1);
                }

                yield* tablet.expectCount(HELD_EDITS, 1);
                if (household === 'participant') {
                    return { deviceB, clouds, phone, tablet };
                }
                yield* makeSyncServiceContext(deviceB).run(
                    Effect.flatMap(HouseholdMembershipService, service => service.dropHouseholdData())
                );
                expect(yield* tablet.column<string>(`SELECT json_extract(payload, '$.destination') AS value FROM ${HELD_EDITS}`)).toEqual([
                    household === 'removed' ? PERSONAL_SYNC_ZONE : HOUSEHOLD_SYNC_ZONE
                ]);

                return { deviceB, clouds, phone, tablet };
            });

        const fetchedTransaction = (records: SyncApplyBatchInterface['records']) => {
            const [incoming] = records.filter(item => openRecord(item).recordType === 'Transaction');
            const record = openRecord(incoming);

            return {
                ...record,
                zoneName: 'Personal',
                ownerName: '__defaultOwner__',
                systemFields: incoming.systemFields ?? '',
                encryptedFields: Schema.decodeUnknownSync(
                    Schema.Record(Schema.String, Schema.Union([Schema.String, Schema.Finite, Schema.Boolean]))
                )(record.encryptedFields)
            };
        };

        const privateFetch = Effect.gen(function* () {
            const state = yield* CloudSyncSessionState;
            const service = yield* syncService;

            yield* state.refreshZones();

            return {
                fetchRecord: vi.spyOn(yield* CloudSyncTransport, 'fetchRecord'),
                completeShared: service.handleDidFetch({ scope: ICloudSyncScope.SHARED }),
                complete: service.handleDidFetch({ scope: ICloudSyncScope.PRIVATE })
            };
        });

        it.effect.each(['removed', 'absent', 'participant'] as const)(
            'keeps a held split through the first empty private fetch: %s',
            household =>
                Effect.gen(function* () {
                    const { deviceB, clouds, phone, tablet } = yield* holdPrivateSplit(household);

                    yield* replaceAccount()(phone);
                    yield* uploadDevice(testDb, clouds);
                    const context = makeSyncServiceContext(deviceB);
                    const undelivered = fetchedTransaction(clouds.personal.pull('confirmation').flatMap(batch => batch.records));

                    context.transport.behavior.joinedHousehold =
                        household === 'participant' ? { zoneName: 'household-zone', ownerName: 'Bob' } : null;
                    yield* context.run(
                        Effect.gen(function* () {
                            const { complete, completeShared, fetchRecord } = yield* privateFetch;
                            const [recordName] = yield* tablet.column<string>(`SELECT sync_id AS value FROM ${HELD_EDITS}`);
                            const personal = [ICloudSyncScope.PRIVATE, 'Personal', recordName];
                            const householdRead =
                                household === 'participant'
                                    ? [ICloudSyncScope.SHARED, 'household-zone', recordName]
                                    : [ICloudSyncScope.PRIVATE, 'Household', recordName];

                            if (household === 'participant') {
                                yield* completeShared;
                                yield* tablet.expectCount(`${HELD_EDITS} AND json_extract(payload, '$.awaited') = 1`, 1);
                            }
                            yield* complete;
                            expect(fetchRecord).not.toHaveBeenCalled();
                            fetchRecord.mockImplementation((_scope, zoneName) =>
                                Effect.succeed(zoneName === 'Personal' ? undelivered : null)
                            );
                            yield* complete;
                            expect(fetchRecord.mock.calls).toEqual(household === 'removed' ? [personal] : [householdRead, personal]);
                        })
                    );
                    yield* tablet.expectCount(HELD_EDITS, 1);
                    expectNoRejections(yield* pullZones(deviceB, clouds.personal, 'tablet', [PERSONAL_SYNC_ZONE]));
                    yield* tablet.expectAmounts(LUNCH, [3 * PRECISION, 7 * PRECISION]);
                    yield* tablet.expectCount(HELD_EDITS, 0);
                })
        );

        it.effect('retires a rejected split only once the exact live destination has been delivered', () =>
            Effect.gen(function* () {
                const { deviceB, clouds, tablet } = yield* holdSharedSplit;
                const records = clouds.personal.pull('tablet').flatMap(batch => batch.records);
                const [transaction] = records.filter(record => openRecord(record).recordType === 'Transaction');
                const conflict = editRecord(transaction, { externalId: 'other-payment' });
                const remote = fetchedTransaction([conflict]);

                yield* makeSyncServiceContext(deviceB).run(
                    Effect.gen(function* () {
                        const { complete, fetchRecord } = yield* privateFetch;

                        fetchRecord.mockImplementation((_scope, zoneName) => Effect.succeed(zoneName === 'Personal' ? remote : null));
                        yield* complete;
                        yield* tablet.expectCount(HELD_EDITS, 1);
                        const delivered = records.map(record => (record === transaction ? conflict : record));
                        const result = yield* onShareDevice(
                            deviceB,
                            Effect.flatMap(recordDelivery, ({ apply }) => apply(delivered))
                        );

                        expectNoRejections([result]);
                        yield* tablet.expectCount("transactions WHERE external_id = 'other-payment'", 1);
                        yield* tablet.expectCount(HELD_EDITS, 1);
                        yield* tablet.run("UPDATE transactions SET type = 'TRANSFER' WHERE external_id = 'other-payment'");
                        fetchRecord.mockClear();
                        yield* complete;
                        expect(fetchRecord).not.toHaveBeenCalled();
                        yield* tablet.expectCount(HELD_EDITS, 1);
                        yield* tablet.run("UPDATE transactions SET type = 'EXPENSE' WHERE external_id = 'other-payment'");
                        fetchRecord.mockReturnValueOnce(Effect.succeed(fetchedTransaction(records)));
                        yield* complete;
                        yield* tablet.expectCount(HELD_EDITS, 1);
                        yield* complete;
                        yield* tablet.expectCount(HELD_EDITS, 0);
                        fetchRecord.mockClear();
                        yield* complete;
                        expect(fetchRecord).not.toHaveBeenCalled();
                    })
                );
            })
        );

        it.effect('checks the undiscovered household and follows a tombstone before retiring a split', () =>
            Effect.gen(function* () {
                const { deviceB, clouds, tablet } = yield* holdSharedSplit;
                const remote = fetchedTransaction(clouds.personal.pull('tablet').flatMap(batch => batch.records));
                const context = makeSyncServiceContext(deviceB);

                yield* tablet.run("DELETE FROM sync_zone_registry WHERE zone_label = 'household'");
                yield* tablet.run(`UPDATE sync_record SET payload = json_set(payload, '$.destination', 'household', '$.isAccountDeleted', json('false'), '$.awaited', 1)
                    WHERE sync_zone = '${MOVED_ENTRIES_SYNC_ZONE}'`);
                context.transport.behavior.joinedHousehold = { zoneName: 'Household', ownerName: 'Bob' };
                yield* context.run(
                    Effect.gen(function* () {
                        const { complete, fetchRecord } = yield* privateFetch;
                        const shared = { ...remote, zoneName: 'Household', ownerName: 'Bob' };
                        const tombstone = {
                            ...shared,
                            encryptedFields: { ...shared.encryptedFields, deletedAt: 123, movedTo: PERSONAL_SYNC_ZONE }
                        };

                        fetchRecord.mockReturnValueOnce(Effect.succeed(null)).mockReturnValueOnce(Effect.succeed(shared));
                        yield* complete;
                        yield* tablet.expectCount(HELD_EDITS, 1);
                        fetchRecord
                            .mockReturnValueOnce(Effect.succeed(null))
                            .mockReturnValueOnce(Effect.succeed(tombstone))
                            .mockReturnValueOnce(Effect.succeed(remote));
                        yield* complete;
                        yield* tablet.expectCount(HELD_EDITS, 1);
                        fetchRecord
                            .mockReturnValueOnce(Effect.succeed(null))
                            .mockReturnValueOnce(Effect.succeed(tombstone))
                            .mockReturnValueOnce(
                                Effect.succeed({ ...remote, encryptedFields: { ...remote.encryptedFields, deletedAt: 456 } })
                            );
                        yield* complete;
                        yield* tablet.expectCount(HELD_EDITS, 0);
                        expect(fetchRecord.mock.calls.slice(-3)).toEqual([
                            [ICloudSyncScope.PRIVATE, 'Household', remote.recordName],
                            [ICloudSyncScope.SHARED, 'Household', remote.recordName],
                            [ICloudSyncScope.PRIVATE, 'Personal', remote.recordName]
                        ]);
                    })
                );
            })
        );

        it.effect('keeps an edit when an unshare hard-deletes the household payment between confirmation reads', () =>
            Effect.gen(function* () {
                const { deviceB, clouds, phone, tablet } = yield* editShared(seedLunch);
                const shared = fetchedTransaction(clouds.household.pull('confirmation').flatMap(batch => batch.records));

                yield* deleteSourceAccount(deviceB, HOUSEHOLD_SYNC_ZONE);
                yield* unshare(testDb)(phone);
                yield* uploadDevice(testDb, clouds);
                const personal = fetchedTransaction(clouds.personal.pull('confirmation').flatMap(batch => batch.records));
                const removed = clouds.household.pull('confirmation').flatMap(batch => batch.deletions);

                expect(removed.some(deletion => deletion.recordName === personal.recordName)).toBe(true);
                yield* makeSyncServiceContext(deviceB).run(
                    Effect.gen(function* () {
                        const { complete, fetchRecord } = yield* privateFetch;

                        yield* complete;
                        expect(fetchRecord).not.toHaveBeenCalled();
                        fetchRecord
                            .mockImplementationOnce((_scope, zoneName) =>
                                Effect.succeed(zoneName === 'Personal' ? null : { ...shared, zoneName })
                            )
                            .mockImplementationOnce((_scope, zoneName) => Effect.succeed(zoneName === 'Personal' ? personal : null));
                        yield* complete;
                        expect(fetchRecord.mock.calls).toEqual([
                            [ICloudSyncScope.PRIVATE, 'household-zone', personal.recordName],
                            [ICloudSyncScope.PRIVATE, 'Personal', personal.recordName]
                        ]);
                    })
                );
                yield* tablet.expectCount(HELD_EDITS, 1);
                expectNoRejections(yield* pullZones(deviceB, clouds.personal, 'tablet', [PERSONAL_SYNC_ZONE]));
                yield* tablet.expectAmounts(LUNCH, [4 * PRECISION, 6 * PRECISION]);
                yield* tablet.expectCount(HELD_EDITS, 0);
            })
        );

        it.effect('rechecks an empty household when the payment moves there between confirmation reads', () =>
            Effect.gen(function* () {
                const { deviceB, clouds, tablet } = yield* holdPrivateSplit('participant');
                const personal = fetchedTransaction(clouds.personal.pull('confirmation').flatMap(batch => batch.records));
                const joined = { zoneName: 'household-zone', ownerName: 'Bob' };
                const shared = { ...personal, ...joined };
                const moved = { ...personal, encryptedFields: { deletedAt: 123, movedTo: HOUSEHOLD_SYNC_ZONE } };
                const reverse = { ...shared, encryptedFields: { deletedAt: 456, movedTo: PERSONAL_SYNC_ZONE } };
                const context = makeSyncServiceContext(deviceB);

                context.transport.behavior.joinedHousehold = joined;
                yield* context.run(
                    Effect.gen(function* () {
                        const { complete, fetchRecord } = yield* privateFetch;
                        const householdRead = [ICloudSyncScope.SHARED, joined.zoneName, personal.recordName];
                        const personalRead = [ICloudSyncScope.PRIVATE, personal.zoneName, personal.recordName];

                        yield* complete;
                        fetchRecord
                            .mockReturnValueOnce(Effect.succeed(null))
                            .mockReturnValueOnce(Effect.succeed(moved))
                            .mockReturnValueOnce(Effect.succeed(shared));
                        yield* complete;
                        expect(fetchRecord.mock.calls).toEqual([householdRead, personalRead, householdRead]);
                        yield* tablet.expectCount(HELD_EDITS, 1);
                        fetchRecord.mockClear();
                        fetchRecord.mockReturnValueOnce(Effect.succeed(reverse)).mockReturnValueOnce(Effect.succeed(moved));
                        yield* complete;
                        expect(fetchRecord.mock.calls).toEqual([householdRead, personalRead]);
                        yield* tablet.expectCount(HELD_EDITS, 1);
                        fetchRecord.mockReturnValueOnce(Effect.succeed(null)).mockReturnValueOnce(Effect.succeed(moved));
                        yield* complete;
                        yield* tablet.expectCount(HELD_EDITS, 0);
                    })
                );
            })
        );

        it.effect('keeps an edit while a standalone household transfer leg waits for its home', () =>
            Effect.gen(function* () {
                const { deviceB, clouds, phone, tablet } = yield* startAccountPair(SyncZoneRoleEnum.OWNER);

                yield* phone.topUp;
                yield* syncBoth(deviceB, clouds);
                yield* tablet.editAmount('top-up');
                yield* deleteSourceAccount(deviceB, PERSONAL_SYNC_ZONE);
                yield* phone.openAccount('mono-new');
                yield* replaceAccount('mono-new')(phone);
                yield* uploadDevice(testDb, clouds);
                expectNoRejections(yield* pullHousehold(deviceB, clouds, 'tablet'));
                const [linkId] = yield* tablet.column<string>(
                    "SELECT sync_id AS value FROM sync_record WHERE record_type = 'TransactionLeg'"
                );

                expect(
                    yield* tablet.column<string>(
                        `SELECT sync_id AS value FROM transactions WHERE type = 'TRANSFER' AND deleted_at IS NULL
                            AND (from_account_id IS NULL) <> (to_account_id IS NULL)`
                    )
                ).toEqual([linkId]);
                yield* tablet.expectState({ pending: 0 });
                yield* makeSyncServiceContext(deviceB).run(
                    Effect.gen(function* () {
                        const { complete, fetchRecord } = yield* privateFetch;

                        yield* complete;
                        expect(fetchRecord).toHaveBeenCalledTimes(2);
                        yield* tablet.expectCount(HELD_EDITS, 1);
                        clouds.household.remove('TransactionLeg', HOUSEHOLD_SYNC_ZONE, linkId);
                        expectNoRejections(yield* pullHousehold(deviceB, clouds, 'tablet'));
                        yield* complete;
                        yield* tablet.expectCount(HELD_EDITS, 0);
                    })
                );
                yield* expectLedgers(testDb, deviceB);
            })
        );

        it.effect('requires the registered owner for both live and empty shared reads', () =>
            Effect.gen(function* () {
                const { deviceB, clouds, tablet } = yield* holdPrivateSplit('participant');
                const personal = fetchedTransaction(clouds.personal.pull('confirmation').flatMap(batch => batch.records));
                const other = { ...personal, zoneName: 'household-zone', ownerName: 'Other' };
                const joined = { zoneName: other.zoneName, ownerName: 'Bob' };
                const context = makeSyncServiceContext(deviceB);

                yield* context.run(
                    Effect.gen(function* () {
                        const { complete, fetchRecord } = yield* privateFetch;

                        yield* complete;
                        yield* complete;
                        yield* tablet.expectCount(HELD_EDITS, 1);
                        context.transport.behavior.joinedHousehold = joined;
                        fetchRecord.mockReturnValueOnce(
                            Effect.sync(() => {
                                context.transport.behavior.joinedHousehold = other;

                                return null;
                            })
                        );
                        yield* complete;
                        yield* tablet.expectCount(HELD_EDITS, 1);
                        context.transport.behavior.joinedHousehold = joined;
                        fetchRecord.mockClear();
                        fetchRecord.mockReturnValueOnce(Effect.succeed(other));
                        yield* complete;
                        expect(fetchRecord.mock.calls).toEqual([[ICloudSyncScope.SHARED, other.zoneName, other.recordName]]);
                        yield* tablet.expectCount(HELD_EDITS, 1);
                        yield* complete;
                        yield* tablet.expectCount(HELD_EDITS, 0);
                    })
                );
            })
        );

        it.effect('stops confirmations on the first failure and rotates a bounded batch past undelivered edits', () =>
            Effect.gen(function* () {
                const { deviceB, tablet } = yield* holdPrivateSplit('removed');

                yield* tablet.run(`INSERT INTO sync_record (sync_zone, sync_id, record_type, payload)
                    SELECT sync_zone, 'held-' || value, record_type, payload FROM sync_record, json_each('[1,2,3,4,5,6]')
                    WHERE sync_zone = '${MOVED_ENTRIES_SYNC_ZONE}'`);
                yield* makeSyncServiceContext(deviceB).run(
                    Effect.gen(function* () {
                        const { complete, fetchRecord } = yield* privateFetch;

                        yield* complete;
                        fetchRecord.mockReturnValueOnce(
                            Effect.fail(CloudSyncTransportError.make({ code: ICloudErrorCode.NETWORK_UNAVAILABLE, message: 'offline' }))
                        );
                        yield* complete;
                        expect(fetchRecord).toHaveBeenCalledTimes(1);
                        yield* tablet.expectCount(HELD_EDITS, 7);
                        fetchRecord.mockClear();
                        fetchRecord.mockImplementation((_scope, zoneName, recordName) =>
                            Effect.succeed({
                                zoneName,
                                recordName,
                                ownerName: '__defaultOwner__',
                                recordType: 'Transaction',
                                schemaVersion: SYNC_RECORD_SCHEMA_VERSION,
                                systemFields: 'live',
                                encryptedFields: {}
                            })
                        );
                        yield* complete;
                        expect(fetchRecord).toHaveBeenCalledTimes(4);
                        yield* complete;
                        expect(new Set(fetchRecord.mock.calls.map(call => call[2])).size).toBe(7);
                        yield* tablet.expectCount(HELD_EDITS, 7);
                    })
                );
            })
        );

        it.effect.each([
            { isShared: true, remaining: 0, pending: false, movedFrom: HOUSEHOLD_SYNC_ZONE },
            { isShared: false, remaining: 0, pending: false, movedFrom: HOUSEHOLD_SYNC_ZONE },
            { isShared: false, remaining: 0, pending: true, movedFrom: HOUSEHOLD_SYNC_ZONE },
            { isShared: false, remaining: 0, pending: true, movedFrom: PERSONAL_SYNC_ZONE },
            { isShared: false, remaining: 1, pending: true, movedFrom: '' }
        ])('guards a held private split after leaving a household: %j', ({ isShared, remaining, pending, movedFrom }) =>
            Effect.gen(function* () {
                const { deviceB, clouds, phone, tablet } = yield* holdPrivateSplit('removed', pending);

                yield* isShared ? replaceAccount('mono-new')(phone) : replaceAccount()(phone);
                yield* uploadDevice(testDb, clouds);
                const records = (isShared ? clouds.household : clouds.personal).pull('tablet').flatMap(batch => batch.records);

                yield* onShareDevice(
                    deviceB,
                    Effect.gen(function* () {
                        const { apply, complete } = yield* recordDelivery;
                        const arriving = records.map(record =>
                            !isShared && openRecord(record).recordType === 'Transaction' ? editRecord(record, { movedFrom }) : record
                        );

                        const delivered = pending ? arriving.filter(record => openRecord(record).recordType === 'Transaction') : arriving;

                        expectNoRejections([yield* apply(delivered)]);
                        if (pending) {
                            yield* tablet.expectCount("sync_pending WHERE sync_zone = 'personal' AND record_type = 'Transaction'", 1);
                        } else {
                            yield* tablet.expectAmounts(LUNCH, [AMOUNT]);
                        }
                        yield* tablet.run(
                            `INSERT INTO sync_pending (sync_zone, sync_id, record_type, missing_record_type, missing_sync_id, payload)
                            SELECT 'household', sync_id, 'Transaction', 'accounts', 'absent', '{}' FROM ${HELD_EDITS}`
                        );
                        yield* complete([HOUSEHOLD_SYNC_ZONE]);
                        yield* complete([PERSONAL_SYNC_ZONE]);
                        yield* tablet.expectCount(HELD_EDITS, 1);
                    })
                );
                yield* makeSyncServiceContext(deviceB).run(
                    Effect.gen(function* () {
                        const { complete, fetchRecord } = yield* privateFetch;

                        if (!isShared) {
                            const live = fetchedTransaction(records);

                            fetchRecord.mockReturnValueOnce(
                                Effect.succeed({
                                    ...live,
                                    encryptedFields: { ...live.encryptedFields, movedFrom, title: 'Undelivered change' }
                                })
                            );
                        }
                        yield* complete;
                        expect(fetchRecord).toHaveBeenCalledTimes(1 - remaining);
                    })
                );
                yield* tablet.expectCount(HELD_EDITS, remaining);
            })
        );

        it.effect.each([false, true])('restores a held edit only on a fetch restart, fresh backup: %s', isFresh =>
            Effect.gen(function* () {
                const { deviceB, clouds, tablet } = yield* holdSharedSplit;

                yield* onShareDevice(
                    deviceB,
                    Effect.flatMap(SyncRestoreReconciliationService, service => service.prepare(isFresh)).pipe(
                        Effect.provide(SyncRestoreReconciliationService.layer)
                    )
                );
                yield* tablet.expectCount(
                    `sync_record WHERE sync_zone <> '${MOVED_ENTRIES_SYNC_ZONE}'
                        AND (payload IS NOT NULL OR system_fields IS NOT NULL OR updated_at <> 0)`,
                    0
                );
                yield* tablet.expectCount(HELD_EDITS, isFresh ? 0 : 1);
                expectNoRejections(yield* pullZones(deviceB, clouds.personal, 'tablet', [PERSONAL_SYNC_ZONE]));
                yield* tablet.expectAmounts(LUNCH, isFresh ? [AMOUNT] : [4 * PRECISION, 6 * PRECISION]);
                yield* tablet.expectCount(HELD_EDITS, 0);
            })
        );

        it.effect.each([true, false])('combines a member’s split with a local household move only from an owned account: %s', isOwn =>
            Effect.gen(function* () {
                const { clouds, memberDb, phone, member } = yield* startHouseholdWithMember;
                const memberClouds = { personal: new FakeCloudTransport(), household: clouds.household };
                const source = isOwn ? phone : member;

                yield* source.seed.accountPair();
                yield* seedLunch(source);
                yield* phone.seed.account({ title: 'Destination', externalId: 'mono-new' });
                yield* uploadDevice(testDb, clouds);
                yield* uploadDevice(memberDb, memberClouds);
                yield* share('mono-from')(source, isOwn ? testDb : memberDb);
                yield* share('mono-new')(phone);
                yield* uploadDevice(testDb, clouds);
                yield* uploadDevice(memberDb, memberClouds);
                expectNoRejections(yield* pullHousehold(testDb, clouds, 'phone'));
                expectNoRejections(yield* pullHousehold(memberDb, clouds, 'member'));

                yield* phone.move(LUNCH, 'mono-new');
                yield* splitAgainstMove.edit(member);
                yield* uploadDevice(memberDb, memberClouds);
                expectNoRejections(yield* pullHousehold(testDb, clouds, 'phone'));
                yield* phone.expectAmounts(LUNCH, isOwn ? [3 * PRECISION, 7 * PRECISION] : [AMOUNT]);
                expect(yield* phone.column(ACCOUNTS_WITH_MONEY)).toEqual(['mono-new']);
            })
        );

        it.effect('keeps only the account owner’s split when a member’s payment moves to a private account', () =>
            Effect.gen(function* () {
                const { deviceB, clouds, memberDb, phone, tablet, member } = yield* startHouseholdWithMember;

                yield* phone.seed.accountPair();
                yield* phone.openAccount('mono-new');
                yield* syncBoth(deviceB, clouds);
                yield* share('mono-from')(phone);
                yield* syncBoth(deviceB, clouds);
                expectNoRejections(yield* pullHousehold(memberDb, clouds, 'member'));
                yield* member.seed.manualExpense({
                    accountId: yield* member.accountId(),
                    amount: AMOUNT,
                    operatedAt: OPERATED_AT,
                    externalId: LUNCH
                });
                yield* member.refresh;
                yield* uploadDevice(memberDb, { personal: new FakeCloudTransport(), household: clouds.household });
                yield* syncBoth(deviceB, clouds);
                yield* tablet.expectCount("sync_record WHERE sync_zone = 'personal' AND sync_id IN (SELECT sync_id FROM transactions)", 0);
                yield* tablet.save(LUNCH, { amounts: [4, 6] }, 60);
                yield* member.save(LUNCH, { amounts: [3, 7] }, 60);
                yield* replaceAccount()(phone);
                yield* uploadDevice(testDb, clouds);

                expectNoRejections(yield* pullHousehold(deviceB, clouds, 'tablet'));
                expectNoRejections(yield* pullHousehold(memberDb, clouds, 'member'));
                yield* tablet.expectCount(HELD_EDITS, 1);
                yield* member.expectCount(HELD_EDITS, 0);
                yield* member.expectCount('transactions', 0);
                yield* syncBoth(deviceB, clouds);
                for (const device of [phone, tablet]) {
                    yield* device.expectAmounts(LUNCH, [4 * PRECISION, 6 * PRECISION]);
                    yield* device.expectCount("transactions WHERE sync_zone = 'personal'", 1);
                    yield* device.expectState({ balances: [-AMOUNT], pending: 0, outbox: [] });
                }
                yield* expectLedgers(testDb, deviceB, memberDb);
            })
        );

        it.effect.each(['missing account', 'paused schema', 'later title save'])('restores a held split after a %s', reason =>
            Effect.gen(function* () {
                const { deviceB, clouds, phone, tablet } = yield* editShared(seedLunch);

                yield* phone.seed.account({ externalId: 'mono-new', title: 'New' });
                yield* replaceAccount()(phone);
                yield* uploadDevice(testDb, clouds);
                if (reason === 'later title save') {
                    yield* rename(phone);
                    yield* uploadDevice(testDb, clouds);
                }

                expectNoRejections(yield* pullZones(deviceB, clouds.household, 'tablet', [HOUSEHOLD_SYNC_ZONE]));
                yield* tablet.expectCount(HELD_EDITS, 1);
                const records = clouds.personal.pull('tablet').flatMap(batch => batch.records);
                const transactions = records.filter(record => openRecord(record).recordType === 'Transaction');
                const others = records.filter(record => !transactions.includes(record));

                expect(transactions).toHaveLength(1);
                yield* onShareDevice(
                    deviceB,
                    Effect.gen(function* () {
                        const { apply, complete, service } = yield* recordDelivery;
                        const [transaction] = transactions;
                        const record = openRecord(transaction);

                        if (reason === 'later title save') {
                            expect(record.encryptedFields['movedFrom']).toBeUndefined();
                            expectNoRejections([yield* apply(records)]);
                            yield* tablet.expectCount("transactions WHERE title = 'Edited offline'", 1);
                        } else {
                            const paused = reason === 'paused schema';
                            const newer = { ...transaction, record: { ...record, schemaVersion: SYNC_RECORD_SCHEMA_VERSION + 1 } };

                            expectNoRejections([yield* apply(paused ? [newer] : transactions)]);
                            yield* tablet.expectCount("sync_pending WHERE sync_zone = 'personal' AND record_type = 'Transaction'", 1);
                            yield* complete([PERSONAL_SYNC_ZONE]);
                            yield* complete([PERSONAL_SYNC_ZONE]);
                            yield* tablet.expectCount(HELD_EDITS, 1);
                            if (paused) {
                                yield* tablet.run(
                                    `UPDATE sync_pending SET payload = json_set(payload, '$.schemaVersion', ?)`,
                                    SYNC_RECORD_SCHEMA_VERSION
                                );
                                expectNoRejections([yield* service.resume()]);
                            }
                            expectNoRejections([yield* apply(others)]);
                        }
                    })
                );
                yield* tablet.expectCount(HELD_EDITS, 0);
                yield* tablet.expectAmounts(LUNCH, [4 * PRECISION, 6 * PRECISION]);
                yield* expectNoSharedPayment(deviceB);
                yield* syncBoth(deviceB, clouds);
                yield* tablet.expectState({ balances: [-AMOUNT], pending: 0, outbox: [] });
                yield* expectLedgers(testDb, deviceB);
            })
        );

        it.effect.each([{ isMoved: true }, { isMoved: false }])(
            'waits through one empty destination fetch and verifies absence after two failed reads, moved: $isMoved',
            ({ isMoved }) =>
                Effect.gen(function* () {
                    const { deviceB, clouds, phone, tablet } = yield* editShared(splitAgainstMove.seed);

                    yield* isMoved ? replaceAccount()(phone) : phone.remove(LUNCH, 'hard');
                    yield* uploadDevice(testDb, clouds);

                    yield* onShareDevice(
                        deviceB,
                        Effect.gen(function* () {
                            const { service, complete } = yield* recordDelivery;

                            for (const batch of clouds.household.pull('tablet')) {
                                expectNoRejections([yield* service.apply(batch, true)]);
                            }
                            yield* complete([HOUSEHOLD_SYNC_ZONE]);
                        })
                    );
                    yield* makeSyncServiceContext(deviceB).run(
                        Effect.gen(function* () {
                            const { complete, fetchRecord } = yield* privateFetch;
                            const [recordName] = yield* tablet.column<string>(`SELECT sync_id AS value FROM ${HELD_EDITS}`);
                            const personal = [ICloudSyncScope.PRIVATE, 'Personal', recordName];
                            const firstRead = isMoved ? [ICloudSyncScope.PRIVATE, 'household-zone', recordName] : personal;
                            const offline = Effect.fail(
                                CloudSyncTransportError.make({ code: ICloudErrorCode.NETWORK_UNAVAILABLE, message: 'offline' })
                            );

                            yield* complete;
                            expect(fetchRecord).not.toHaveBeenCalled();
                            fetchRecord.mockReturnValueOnce(offline).mockReturnValueOnce(offline);
                            yield* complete;
                            yield* complete;
                            expect(fetchRecord.mock.calls).toEqual([firstRead, firstRead]);
                            yield* tablet.expectCount(HELD_EDITS, 1);
                            if (isMoved) {
                                fetchRecord.mockClear();
                                fetchRecord.mockReturnValueOnce(Effect.succeed(null)).mockReturnValueOnce(offline);
                                yield* complete;
                                expect(fetchRecord.mock.calls).toEqual([firstRead, personal]);
                                yield* tablet.expectCount(HELD_EDITS, 1);
                            } else {
                                yield* complete;
                                yield* tablet.expectCount(HELD_EDITS, 0);
                                yield* complete;
                                expect(fetchRecord).toHaveBeenCalledTimes(3);
                            }
                        })
                    );
                    yield* tablet.expectCount('transactions', 0);
                    yield* expectNoSharedPayment(deviceB);
                    expectNoRejections(yield* pullZones(deviceB, clouds.personal, 'tablet', [PERSONAL_SYNC_ZONE]));
                    yield* tablet.expectCount(HELD_EDITS, 0);
                    yield* syncBoth(deviceB, clouds);
                    yield* tablet.expectCount('transactions', Number(isMoved));
                    yield* tablet.expectState({ balances: isMoved ? [-AMOUNT] : [], pending: 0, outbox: [] });
                    if (isMoved) {
                        yield* tablet.expectAmounts(LUNCH, [4 * PRECISION, 6 * PRECISION]);
                    }
                    yield* expectLedgers(testDb, deviceB);
                })
        );
    });

    shareDevices('a transfer arriving before the offline destination', it => {
        it.effect.each([{ isShared: true }, { isShared: false }])('keeps only a shared destination, shared: $isShared', ({ isShared }) =>
            Effect.gen(function* () {
                const { deviceB, clouds } = yield* startHousehold(SyncZoneRoleEnum.OWNER);
                const phone = { ...editsOf(testDb), ...readsOf(testDb) };
                const tablet = { ...editsOf(deviceB), ...readsOf(deviceB) };

                yield* new TestSeedService(testDb).accountPair();
                yield* accountMoves.seed(phone);
                yield* syncBoth(deviceB, clouds);
                yield* accountMoves.edit(tablet);
                yield* moveEntry(phone, 'CREDIT', 'spare-a');
                yield* shareTogether('mono-from', 'mono-to', 'spare-a', ...(isShared ? ['spare-b'] : []))(phone);
                yield* uploadDevice(testDb, clouds);

                const [destination] = yield* tablet.column<string>(`SELECT sync_id AS value FROM accounts WHERE external_id = 'spare-b'`);
                const records = clouds.household.pull('tablet').flatMap(batch => batch.records);
                const accounts = records.filter(record => openRecord(record).recordType === 'Account');
                const transfers = records.filter(record => openRecord(record).recordType === 'Transaction');
                const late = accounts.filter(record => openRecord(record).recordName === destination);
                const expected = isShared ? accountMoves.expected : ['Spare A CREDIT Spare A', 'Test Account DEBIT Test Account'];

                expect(transfers).toHaveLength(1);
                expect(yield* encodeJson(transfers)).not.toContain(destination);
                expect(late).toHaveLength(isShared ? 1 : 0);
                yield* onShareDevice(
                    deviceB,
                    Effect.gen(function* () {
                        const { apply, complete } = yield* recordDelivery;

                        expectNoRejections([yield* apply(accounts.filter(record => !late.includes(record)))]);
                        expectNoRejections([yield* apply(transfers)]);
                        expect(yield* tablet.column<string>(`SELECT missing_sync_id AS value FROM sync_pending`)).toEqual([destination]);

                        if (isShared) {
                            expectNoRejections([yield* apply(late)]);
                            yield* tablet.expectState({ pending: 0 });
                        }

                        yield* complete([PERSONAL_SYNC_ZONE, HOUSEHOLD_SYNC_ZONE]);
                    })
                );
                expect(yield* tablet.column<string>(accountMoves.read)).toEqual(expected);
                yield* tablet.expectState({ pending: 0 });
                yield* syncBoth(deviceB, clouds);
                expect(yield* phone.column<string>(accountMoves.read)).toEqual(expected);

                if (!isShared) {
                    expect(yield* encodeJson(clouds.household.pull('new member'))).not.toContain(destination);
                }

                yield* expectLedgers(testDb, deviceB);
            })
        );
    });

    shareDevices('a merge that is still on its way', it => {
        it.effect('keeps its parts waiting for it when an edited one stops being shared first', () =>
            Effect.gen(function* () {
                const { deviceB, clouds } = yield* startHousehold(SyncZoneRoleEnum.OWNER);
                const phone = { ...editsOf(testDb), ...readsOf(testDb) };
                const tablet = { ...editsOf(deviceB), ...readsOf(deviceB) };
                const pull = (database: typeof testDb, deviceId: string) =>
                    Effect.forEach(['personal', 'household'] as const, zone => pullZones(database, clouds[zone], deviceId, [zone]));
                const apply = (batch: SyncApplyBatchInterface) =>
                    onShareDevice(
                        deviceB,
                        Effect.flatMap(SyncApplyService, service => service.apply(batch, true))
                    );

                yield* new TestSeedService(testDb).accountPair();
                yield* seedMerge(phone);
                yield* share('mono-from', 'mono-to')(phone);
                yield* uploadDevice(testDb, clouds);
                yield* pull(deviceB, 'tablet');
                yield* tablet.expectState({ merges: ['TRANSFER_PAIR'] });

                const [recordName] = yield* phone.column<string>(
                    `SELECT sync_id AS value FROM transactions WHERE consolidation_type IS NOT NULL`
                );

                yield* tablet.comment(LUNCH);
                yield* unshare(testDb)(phone);
                yield* unshare(testDb, 'mono-to')(phone);
                yield* uploadDevice(testDb, clouds);
                yield* apply({ records: [], deletions: [{ recordType: 'Transaction', recordName, zone: HOUSEHOLD_SYNC_ZONE }] });

                const records = clouds.personal.pull('tablet').flatMap(batch => batch.records);
                const isMerge = (incoming: (typeof records)[number]) => openRecord(incoming).recordName === recordName;

                yield* apply({ records: records.filter(record => !isMerge(record)), deletions: [] });
                yield* tablet.expectState({ pending: 2 });
                yield* apply({ records: records.filter(isMerge), deletions: [] });
                yield* pull(deviceB, 'tablet');
                yield* uploadDevice(deviceB, clouds);
                yield* pull(testDb, 'phone');

                for (const device of [tablet, phone]) {
                    yield* device.expectState({
                        merges: ['TRANSFER_PAIR'],
                        balances: [-AMOUNT, AMOUNT],
                        pending: 0,
                        outbox: [],
                        hollow: 0
                    });
                }
                yield* expectLedgers(testDb, deviceB);
            })
        );
    });

    shareDevices('a stale move', it => {
        it.effect('does not tell other devices that the account came from the household', () =>
            Effect.gen(function* () {
                const { deviceB, clouds } = yield* startHousehold(SyncZoneRoleEnum.OWNER);
                const phone = editsOf(testDb);
                const tablet = editsOf(deviceB);
                const pull = (database: typeof testDb, deviceId: string, zone: 'household' | 'personal') =>
                    pullZones(database, clouds[zone], deviceId, [zone]);

                yield* new TestSeedService(testDb).accountPair();
                yield* share('mono-from')(phone);
                yield* uploadDevice(testDb, clouds);
                yield* pull(deviceB, 'tablet', 'personal');
                yield* pull(deviceB, 'tablet', 'household');

                yield* unshare(deviceB)(tablet);
                yield* unshare(testDb)(phone);
                yield* uploadDevice(testDb, clouds);
                yield* pull(deviceB, 'tablet', 'household');
                yield* share('mono-from')(phone);
                yield* uploadDevice(testDb, clouds);
                yield* pull(deviceB, 'tablet', 'household');
                yield* uploadDevice(deviceB, clouds);

                const sources = clouds.household
                    .pull('new device')
                    .flatMap(({ records }) => records.map(openRecord))
                    .filter(({ recordType }) => recordType === 'Account')
                    .map(({ encryptedFields }) => encryptedFields['movedFrom'] ?? null);

                expect(sources).not.toContain(HOUSEHOLD_SYNC_ZONE);
                expect(sources).toHaveLength(1);
                yield* expectLedgers(testDb, deviceB);
            })
        );
    });
});
