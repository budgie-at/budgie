import { buildTransferFeeEntries } from '@app/transaction/utils/build-transfer-fee-entries.util';
import { buildTransferFormEntries } from '@app/transaction/utils/build-transfer-form-entries.util';
import { TestSeedService } from '@budgie-at/test-kit';
import { HouseholdShareService, SyncApplyService } from '@budgie/cloud-sync';
import {
    BudgetCategoryLimitEntityTable,
    convertFromMicroUnits,
    HOUSEHOLD_SYNC_ZONE,
    PERSONAL_SYNC_ZONE,
    RuleActionTypeEnum,
    SyncZoneRoleEnum,
    TransactionRepository
} from '@budgie/contracts';
import { TransactionService } from '@budgie/ledger';
import { describe, expect } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Schema from 'effect/Schema';

import { isDefined } from '@rnw-community/shared';

import {
    expectLedgers,
    expectNoRejections,
    GROCERIES_ID,
    onShareDevice,
    pullZones,
    shareAccount,
    shareDevices,
    startHousehold,
    testDb,
    uploadDevice
} from '../../harness';
import { AMOUNT, EDITED_AMOUNT, editsOf, readsOf } from '../../harness/cloud/merge-edits';
import { openRecord } from '../../harness/cloud/merge-records';
import { syncBoth } from '../../harness/cloud/share-harness';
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
    readonly replacedAccount?: string;
    readonly isKnownGap?: (row: RowInterface) => boolean;
    readonly countWaiting?: (row: RowInterface, isOnTablet: boolean) => number;
}

const encodeJson = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));
const LUNCH = 'tx-expense';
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
    expected: ['Lunch personal 10 -'],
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
    (device, database = testDb) =>
        Effect.gen(function* () {
            yield* device.run('UPDATE settings SET default_instrument_id = (SELECT id FROM instruments WHERE code = ?)', base);
            const [id] = yield* readsOf(database).column<number>('SELECT id AS value FROM transactions');
            const accounts = { fromAccountId: yield* device.accountId(from), toAccountId: yield* device.accountId(to) };
            const amount = convertFromMicroUnits(AMOUNT);

            yield* device.onServices(
                Effect.gen(function* () {
                    const [{ entries }] = yield* (yield* TransactionRepository).findByIds([id]);
                    const stored = entries.map(entry => ({ ...entry, amount: convertFromMicroUnits(entry.amount) }));

                    yield* (yield* TransactionService).updateById(id, {
                        ...accounts,
                        tagIds: [],
                        entries: [
                            ...buildTransferFormEntries(stored, { ...accounts, amount }, amount),
                            ...buildTransferFeeEntries(stored, accounts)
                        ]
                    });
                })
            );
        });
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
const cases: Readonly<Record<string, CaseInterface>> = {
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
        balances: [-EDITED_AMOUNT],
        isKnownGap: ({ zones }) => zones[0] === HOUSEHOLD_SYNC_ZONE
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
        expected: ['Lunch household 10 -'],
        balances: [-AMOUNT]
    },
    'transfer whose edited half stayed on a deleted account': {
        ...topUp,
        seed: phone => Effect.andThen(phone.openAccount('mono-new'), phone.topUp),
        edit: tablet => tablet.save('top-up', { amounts: [7, 7] }, 60),
        move: replaceAccount('mono-new', 'mono-to'),
        expected: ['Top up household 10 - 10 -'],
        balances: [-AMOUNT, AMOUNT]
    },
    'split before a merge, none shared': {
        ...splitBeforeMerge([], []),
        isKnownGap: ({ delivery, isUploadedFirst }) => isUploadedFirst || (delivery.chunkSize === 1 && !isDefined(delivery.order))
    },
    'split before a merge, new shared': splitBeforeMerge([], ['mono-new']),
    'split before a merge, old shared': { ...splitBeforeMerge(['mono-from'], []), isKnownGap: isUploadFirst },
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
    'split of a moved expense, new private': { ...splitAgainstMove, moveBefore: share('mono-from'), isKnownGap: isUploadFirst },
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
        it.effect.each(rows)('sends the $name to the household: $zones $delivery upload first: $isUploadedFirst', row =>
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
                yield* exchange;
                yield* exchange;

                for (const device of [tablet, phone]) {
                    expect(yield* device.column<string>(flow.read)).toEqual(flow.expected);
                    yield* device.expectState({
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
                        const service = yield* SyncApplyService;
                        const apply = (batch: typeof records) => service.apply({ records: batch, deletions: [] }, true);

                        expectNoRejections([yield* apply(accounts.filter(record => !late.includes(record)))]);
                        expectNoRejections([yield* apply(transfers)]);
                        expect(yield* tablet.column<string>(`SELECT missing_sync_id AS value FROM sync_pending`)).toEqual([destination]);

                        if (isShared) {
                            expectNoRejections([yield* apply(late)]);
                            yield* tablet.expectState({ pending: 0 });
                        }

                        yield* service.applyAwaited([PERSONAL_SYNC_ZONE, HOUSEHOLD_SYNC_ZONE], result =>
                            Effect.sync(() => {
                                expectNoRejections([result]);
                            })
                        );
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
