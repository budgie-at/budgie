import { makeTestDbLayer } from '@budgie-at/test-kit';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import { ORDERS, pair, PAIRED, refundsOf, SEPARATE, separate, startWith } from '../../harness/cloud/merge-devices';
import { AMOUNT, byExternalId } from '../../harness/cloud/merge-edits';
import { editRecord, openRecord } from '../../harness/cloud/merge-records';

type Devices = Effect.Success<typeof pair>;
type Device = Devices['phone'];

const ROWS = ['merge', 'source', 'both'] as const;
const TOUCHED = {
    merge: 'consolidation_type IS NOT NULL OR id IN (SELECT consolidation_parent_transaction_id FROM transactions)',
    source: 'consolidation_parent_transaction_id IS NOT NULL',
    both: '1 = 1'
};
const WITHOUT_TYPE = 'UPDATE transactions SET consolidation_type = NULL';
const ENTRY_ON_SOURCE = `UPDATE transaction_entries SET transaction_id = original_transaction_id, original_transaction_id = NULL
    WHERE original_transaction_id IS NOT NULL`;
const ENTRY_NEXT_TO_ITS_COPY = `INSERT INTO transaction_entries (sync_id, sync_zone, type, account_id, transaction_id, amount, exchange_rate)
    SELECT 'left-' || id, sync_zone, type, account_id, original_transaction_id, amount, exchange_rate
    FROM transaction_entries WHERE original_transaction_id IS NOT NULL`;

const localPair = pair.pipe(Effect.tap(({ phone }) => phone.merge));
const duplicate = startWith(device => [device.bank('bank-0'), device.bank('hand-0')]).pipe(
    Effect.tap(({ phone }) => phone.absorb('bank-0', 'hand-0', 'MANUAL_EXPENSE_DUPLICATE'))
);
const refundByHand = refundsOf(50, [20]).pipe(Effect.tap(({ phone }) => phone.mergeRefund()));

const shapes = [
    { shape: 'own entry left on the source', start: localPair, damage: ENTRY_ON_SOURCE },
    { shape: 'own entry left next to its copy', start: localPair, damage: ENTRY_NEXT_TO_ITS_COPY },
    { shape: 'transfer without a type', start: localPair, damage: WITHOUT_TYPE },
    { shape: 'duplicate without a type', start: duplicate, damage: WITHOUT_TYPE }
].map(({ shape, start, damage }) => ({
    shape,
    start: start.pipe(Effect.tap(({ phone }) => Effect.andThen(phone.edit(damage), phone.push)))
}));

const visibleBalances = (device: Device) =>
    device.column<number>(
        `SELECT SUM(CASE WHEN e.type = 'DEBIT' THEN e.amount ELSE -e.amount END) AS value
        FROM transaction_entries e INNER JOIN transactions t ON t.id = e.transaction_id
        WHERE t.deleted_at IS NULL AND t.consolidation_parent_transaction_id IS NULL AND e.deleted_at IS NULL
            AND (e.original_transaction_id IS NULL OR t.consolidation_type = 'REFUND')
        GROUP BY e.account_id ORDER BY value`
    );

const touch = (device: Device, row: (typeof ROWS)[number]) =>
    Effect.gen(function* () {
        const names = yield* device.column<string>(`SELECT sync_id AS value FROM transactions WHERE ${TOUCHED[row]}`);

        for (const record of yield* device.records(...names)) {
            yield* device.deliver(editRecord(record, { comment: 'touched' }));
        }

        yield* device.expectCount(`transactions WHERE comment = 'touched'`, names.length);
        yield* device.matchesLedger;
    });

const mergedInPlaceByOldVersion = pair.pipe(
    Effect.tap(({ phone, tablet }) =>
        Effect.gen(function* () {
            const transfer = byExternalId('tx-expense');
            const income = byExternalId('tx-income');
            const toAccount = `(SELECT id FROM accounts WHERE external_id = 'mono-to')`;

            yield* phone.run(
                `INSERT INTO transaction_entries (sync_id, sync_zone, type, account_id, transaction_id, amount, exchange_rate)
                SELECT 'legacy-to', sync_zone, 'DEBIT', ${toAccount}, id, ${AMOUNT}, 1 FROM transactions WHERE id = ${transfer}`
            );
            yield* phone.run(
                `UPDATE transaction_entries SET transaction_id = ${transfer}, original_transaction_id = ${income} WHERE transaction_id = ${income}`
            );
            yield* phone.run(`UPDATE transactions SET consolidation_parent_transaction_id = ${transfer} WHERE id = ${income}`);
            yield* phone.run(`UPDATE transaction_entries SET external_id = NULL WHERE transaction_id = ${transfer}`);
            yield* phone.edit(
                `UPDATE transactions SET type = 'TRANSFER', created_at = unixepoch('2026-07-10'), external_id = NULL, external_source = NULL,
                    to_account_id = ${toAccount}, consolidation_type = 'TRANSFER_PAIR' WHERE id = ${transfer}`
            );
            yield* phone.push;
            yield* tablet.startAgain();
            expect(yield* visibleBalances(tablet)).toEqual([-AMOUNT, AMOUNT]);
        })
    )
);

const household = (inHousehold: 'tx-expense' | 'tx-income') =>
    startWith(() => []).pipe(
        Effect.tap(({ phone, tablet }) =>
            Effect.gen(function* () {
                yield* phone.bank('tx-expense', { mcc: '4829' });
                yield* phone.bank('tx-income', { mcc: '4829', seconds: 5 });
                yield* phone.merge;
                yield* phone.run(
                    `UPDATE accounts SET sync_zone = 'household' WHERE external_id = ?`,
                    inHousehold === 'tx-income' ? 'mono-to' : 'mono-from'
                );
                yield* phone.run(`UPDATE transactions SET sync_zone = 'household' WHERE external_id = ?`, inHousehold);
                yield* phone.run('UPDATE transaction_entries SET sync_zone = (SELECT sync_zone FROM accounts WHERE id = account_id)');
                yield* phone.run('DELETE FROM sync_outbox');
                yield* phone.run(`DELETE FROM sync_record WHERE record_type = 'Account'`);
                yield* phone.run(
                    `INSERT INTO sync_outbox (record_type, sync_zone, sync_id, operation, changed_columns)
                    SELECT 'Account', sync_zone, sync_id, 'SAVE', '[]' FROM accounts
                    UNION ALL SELECT 'Transaction', sync_zone, sync_id, 'SAVE', '[]' FROM transactions`
                );
                yield* phone.push;
                yield* phone.expectCount(`sync_record WHERE record_type = 'TransactionLeg'`, 1);
                yield* tablet.reset;
            })
        )
    );

const acrossZones = ORDERS.flatMap(delivery => (['tx-income', 'tx-expense'] as const).map(side => ({ delivery, side })));

describe('cloud-sync/entry homes of old data and across zones', () => {
    it.layer(makeTestDbLayer(null), { excludeTestServices: true })('shapes', it => {
        for (const { shape, start } of shapes) {
            it.effect.each(ROWS)(`keeps the total when an old row is touched: ${shape}, %s`, row =>
                Effect.gen(function* () {
                    const { phone, tablet } = yield* start;
                    const before = yield* visibleBalances(phone);

                    yield* touch(phone, row);
                    expect(yield* visibleBalances(phone)).toEqual(before);
                    yield* phone.push;
                    yield* phone.pull();
                    expect(yield* visibleBalances(phone)).toEqual(before);
                    yield* phone.expectState({ outbox: [] });
                    yield* tablet.pull({ chunkSize: 1 });
                    expect(yield* visibleBalances(tablet)).toEqual(before);
                    yield* tablet.matchesLedger;
                })
            );

            it.effect(`leaves an untouched old row as it is: ${shape}`, () =>
                Effect.gen(function* () {
                    const { phone, cloud } = yield* start;
                    const entries = phone.run(
                        'SELECT id, transaction_id, original_transaction_id, amount FROM transaction_entries ORDER BY id'
                    );
                    const before = yield* entries;
                    const [account] = cloud.pull('spy-untouched')[0].records.filter(record => openRecord(record).recordType === 'Account');

                    yield* phone.deliver(editRecord(account, { title: 'renamed' }));
                    yield* phone.resume;
                    expect(yield* entries).toEqual(before);
                    yield* phone.expectState({ outbox: [] });
                })
            );
        }

        it.effect.each(
            ROWS.flatMap(row => [
                { row, damage: WITHOUT_TYPE },
                { row, damage: ENTRY_ON_SOURCE }
            ])
        )('restores the refund money once an old refund is touched: $row, $damage', ({ row, damage }) =>
            Effect.gen(function* () {
                const { phone, tablet, settle } = yield* refundByHand;

                yield* phone.edit(damage);
                yield* phone.push;
                expect(yield* visibleBalances(phone)).toEqual([-110 * AMOUNT]);
                yield* touch(phone, row);
                expect(yield* visibleBalances(phone)).toEqual([-90 * AMOUNT]);
                yield* settle;
                expect(yield* visibleBalances(tablet)).toEqual([-90 * AMOUNT]);
                yield* phone.expectState({ outbox: [] });
            })
        );

        it.effect.each(ROWS)('keeps a typed transfer that an old version merged in place when it is touched: %s', row =>
            Effect.gen(function* () {
                const { phone } = yield* mergedInPlaceByOldVersion;

                yield* touch(phone, row);
                expect(yield* visibleBalances(phone)).toEqual([-AMOUNT, AMOUNT]);
                yield* phone.expectState({ merges: ['TRANSFER_PAIR'] });
            })
        );

        it.effect.each([
            { end: 'leaves', expected: [-AMOUNT, 2 * AMOUNT] },
            { end: 'is deleted', expected: [-AMOUNT, AMOUNT] }
        ])('keeps a transfer that an old version merged in place when its income $end', ({ end, expected }) =>
            Effect.gen(function* () {
                const { phone, tablet, exchange } = yield* mergedInPlaceByOldVersion;

                if (end === 'leaves') {
                    yield* tablet.run(ENTRY_ON_SOURCE);
                    yield* tablet.edit(`UPDATE transactions SET consolidation_parent_transaction_id = NULL`);
                } else {
                    yield* tablet.run('DELETE FROM transaction_entries WHERE original_transaction_id IS NOT NULL');
                    yield* tablet.remove('tx-income', 'hard');
                }

                yield* tablet.push;
                yield* phone.pull();
                expect(yield* visibleBalances(phone)).toEqual(expected);
                yield* phone.expectCount(`transactions WHERE type = 'TRANSFER' AND deleted_at IS NULL`, 1);
                yield* phone.expectState({ merges: [] });
                yield* exchange;
                expect(yield* visibleBalances(tablet)).toEqual(expected);
                yield* tablet.startAgain();
                expect(yield* visibleBalances(tablet)).toEqual(expected);
            })
        );

        it.effect.each(acrossZones)('applies and settles a merge across zones in any order %o', ({ delivery, side }) =>
            Effect.gen(function* () {
                const { tablet, cloud, exchanged } = yield* household(side);

                for (const batch of cloud.pull('fresh-zones', delivery)) {
                    yield* tablet.apply(batch);
                    yield* tablet.matchesLedger;
                    yield* tablet.expectState({ outbox: [] });
                }

                yield* tablet.expectState({ ...PAIRED, pending: 0 });
                yield* exchanged(PAIRED);
            })
        );

        it.effect.each(acrossZones)('returns both sides when a merge across zones is undone %o', ({ delivery, side }) =>
            Effect.gen(function* () {
                const { phone, tablet, exchanged } = yield* household(side);

                yield* tablet.startAgain();
                yield* tablet.pull();
                yield* phone.undo;
                yield* phone.push;
                yield* tablet.pull(delivery);
                yield* tablet.expectState({ ...SEPARATE, pending: 0 });
                yield* exchanged(SEPARATE);
            })
        );

        it.effect.each(acrossZones.flatMap(row => (['phone', 'tablet'] as const).map(editor => ({ ...row, editor }))))(
            'keeps an edit when both devices undo a merge across zones %o',
            ({ delivery, side, editor }) =>
                Effect.gen(function* () {
                    const devices = yield* household(side);
                    const { phone, tablet, both, exchanged } = devices;

                    yield* tablet.startAgain();
                    yield* tablet.pull();
                    yield* both(device => device.undo);
                    yield* devices[editor].save('tx-expense', { amounts: [6] }, 60);
                    yield* phone.push;
                    yield* tablet.pull(delivery);
                    yield* exchanged(separate([-6_000_000, AMOUNT]));
                })
        );

        it.effect.each([
            { first: 'tx-income', second: 'tx-expense' },
            { first: 'tx-expense', second: 'tx-income' }
        ])('finds the waiting merge of a source in the other zone, $first first', ({ first, second }) =>
            Effect.gen(function* () {
                const { tablet, exchanged } = yield* household('tx-income');

                yield* tablet.pullWithout(first, second);
                yield* tablet.receive(first);
                expect((yield* tablet.state).balances).toHaveLength(1);
                yield* tablet.receive(second);
                yield* tablet.expectState({ ...PAIRED, pending: 0, outbox: [] });
                yield* exchanged(PAIRED);
            })
        );
    });
});
