import { TestSeedService } from '@budgie-at/test-kit';
import { SyncZoneRoleEnum } from '@budgie/contracts';
import { describe, expect } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import { expectLedgers, shareAndUpload, shareDevices, startHousehold, testDb, uploadDevice } from '../../harness';
import { AMOUNT, EDITED_AMOUNT, editsOf, readsOf } from '../../harness/cloud/merge-edits';
import { pullAll, syncBoth } from '../../harness/cloud/share-harness';

type Device = ReturnType<typeof editsOf> & ReturnType<typeof readsOf>;

const swapAccounts = (phone: Device) =>
    Effect.andThen(
        phone.edit('UPDATE transactions SET from_account_id = to_account_id, to_account_id = from_account_id'),
        phone.edit(
            `UPDATE transaction_entries SET account_id = (SELECT IIF(e.type = 'CREDIT', t.from_account_id, t.to_account_id)
            FROM transaction_entries e INNER JOIN transactions t ON t.id = e.transaction_id WHERE e.id = transaction_entries.id)`
        )
    );
const ENTRIES = `SELECT e.type || ' ' || a.external_id || ' ' || e.amount || ' ' || t.comment AS value FROM transaction_entries e
    INNER JOIN transactions t ON t.id = e.transaction_id INNER JOIN accounts a ON a.id = e.account_id WHERE e.deleted_at IS NULL ORDER BY 1`;

const rows = [
    {
        name: 'drops the new amount of a transfer that lost its external account',
        shared: ['mono-to'],
        seed: (phone: Device) => phone.topUp,
        change: (phone: Device) => phone.external('mono-from'),
        edit: (tablet: Device) => tablet.editAmount('top-up'),
        transaction: 'top-up',
        entries: [`DEBIT mono-to ${AMOUNT} lunch`]
    },
    {
        name: 'keeps the new amount of a transfer whose accounts were swapped',
        shared: ['mono-from', 'mono-to'],
        seed: (phone: Device) => phone.topUp,
        change: swapAccounts,
        edit: (tablet: Device) => tablet.editAmount('top-up'),
        transaction: 'top-up',
        entries: [`CREDIT mono-to ${EDITED_AMOUNT} lunch`, `DEBIT mono-from ${EDITED_AMOUNT} lunch`]
    },
    {
        name: 'drops the removal of an expense that moved to a new account',
        shared: ['mono-new'],
        seed: (phone: Device) => Effect.andThen(phone.openAccount('mono-new'), phone.bank('tx-expense')),
        change: (phone: Device) => phone.reissue('mono-from', 'mono-new'),
        edit: (tablet: Device) => tablet.archive('mono-from'),
        transaction: 'tx-expense',
        entries: [`CREDIT mono-new ${AMOUNT} lunch`]
    }
].flatMap(row => [true, false].map(isEditFirst => ({ ...row, isEditFirst })));

describe('cloud-sync/changing the accounts while the other device edits offline', () => {
    shareDevices('two devices', it => {
        it.effect.each(rows)(
            '$name, edited copy first: $isEditFirst',
            ({ shared, seed, change, edit, transaction, entries, isEditFirst }) =>
                Effect.gen(function* () {
                    const { deviceB, clouds } = yield* startHousehold(SyncZoneRoleEnum.OWNER);
                    const [phone, tablet] = [testDb, deviceB].map(database => ({ ...editsOf(database), ...readsOf(database) }));

                    clouds.personal.isStrict = true;
                    clouds.household.isStrict = true;
                    yield* new TestSeedService(testDb).accountPair();
                    yield* seed(phone);
                    yield* uploadDevice(testDb, clouds);
                    yield* pullAll(deviceB, clouds, 'tablet');
                    yield* tablet.comment(transaction);
                    yield* edit(tablet);
                    yield* change(phone);
                    yield* uploadDevice(testDb, clouds);

                    for (const account of shared) {
                        yield* shareAndUpload(testDb, clouds, yield* phone.accountId(account));
                    }

                    yield* isEditFirst ? uploadDevice(deviceB, clouds) : Effect.void;
                    yield* syncBoth(deviceB, clouds);
                    yield* syncBoth(deviceB, clouds);

                    for (const device of [phone, tablet]) {
                        expect(yield* device.column(ENTRIES)).toEqual(entries);
                        yield* device.expectCount('sync_pending', 0);
                    }
                    yield* expectLedgers(testDb, deviceB);
                })
        );
    });
});
