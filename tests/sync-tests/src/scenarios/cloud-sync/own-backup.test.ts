import { PORTABLE_COPY_STATEMENTS } from '@app/@generic/drizzle/constant/portable-copy-statements.constant';
import { ExporterService, IMPORT_PRESETS, ImporterService, ImportPresetEnum } from '@budgie/import-export';
import { expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import { makeFamilyZone, openOwnDevices, settleOwnDevices } from '../../harness/cloud/own-devices';

const MY_ACCOUNTS = `SELECT title AS value FROM accounts WHERE sync_zone = 'personal' ORDER BY 1`;
const FAMILY_ROWS = `SELECT json_array(a.title, t.title, e.amount) AS value FROM transactions t INNER JOIN transaction_entries e ON e.transaction_id = t.id
    INNER JOIN accounts a ON a.id = e.account_id WHERE t.sync_zone = 'b' ORDER BY 1`;
const FAMILY_BALANCES = `SELECT json_array(a.title, a.type, b.amount) AS value FROM accounts a INNER JOIN account_balances b ON b.account_id = a.id
    WHERE a.sync_zone = 'b' ORDER BY 1`;
const FOREIGN = ['transactions', 'transaction_entries', 'accounts', 'categories', 'tags', 'sync_record', 'sync_outbox', 'sync_pending'];
const PREPARE_COPY = PORTABLE_COPY_STATEMENTS.filter(statement => statement.startsWith('DELETE') || statement.startsWith('UPDATE'));
const NEW_CSV = [
    'externalId,toAccount,toAmount,toCurrency,fromAccount,fromAmount,fromCurrency,category,operatedAt,comment,mcc',
    'n-1,Vault,-5,USD,,,,Food,01/15/2026 12:30:00,,'
].join('\n');

const openCouple = Effect.gen(function* () {
    const devices = yield* openOwnDevices(['a1', 'b1']);
    const [phone, partner] = devices;
    const family = makeFamilyZone('a');

    for (const device of devices) {
        yield* device.seed.accountPair(null);
        yield* device.run(`UPDATE accounts SET title = '${device.person}-' || id`);
        yield* device.join(family);
    }

    yield* partner.run(`UPDATE accounts SET type = 'CRYPTO_SYNC' WHERE id = (SELECT MIN(id) FROM accounts)`);
    yield* phone.bank('tx-expense');
    yield* partner.bank('tx-income');

    for (const device of devices) {
        for (const syncId of yield* device.column<string>(`SELECT sync_id AS value FROM accounts`)) {
            yield* device.share(syncId);
        }
    }

    for (const device of devices) {
        yield* device.run(`INSERT INTO categories (title, title_search, icon, sync_id) VALUES ('Kids', 'kids', 'Wallet', 'kids')`);
        yield* device.run(
            `UPDATE transaction_entries SET category_id = (SELECT id FROM categories WHERE sync_id = 'kids'), category_source = 'USER'`
        );
    }

    yield* settleOwnDevices(devices);
    yield* phone.expectCount(`transactions WHERE sync_zone = 'b'`, 1);

    return phone;
});

it.effect('a backup holds my data without the payments of the family and without the records of the sync', () =>
    Effect.gen(function* () {
        const phone = yield* openCouple;
        const mine = yield* phone.column(MY_ACCOUNTS);
        const entries = `SELECT json_array(id, amount) AS value FROM transaction_entries WHERE sync_zone = 'personal' ORDER BY id`;
        const before = yield* phone.column(entries);

        expect(before).toHaveLength(1);
        yield* phone.run(`INSERT INTO categories (title, icon, sync_id, sync_zone) VALUES ('Shared', 'Wallet', 'shared', 'b')`);
        yield* phone.run(`UPDATE transaction_entries SET category_id = (SELECT id FROM categories WHERE sync_id = 'shared' AND sync_zone = 'b')
            WHERE sync_zone = 'personal'`);

        yield* phone.run(`INSERT INTO sync_pending (record_type, sync_zone, sync_id, missing_record_type, missing_sync_id, payload)
            VALUES ('Rule', 'personal', 'waiting', 'categories', 'unknown', '{}')`);
        yield* Effect.forEach(PREPARE_COPY, statement => phone.run(statement.replaceAll('migrated.', '')));
        yield* Effect.forEach(FOREIGN, table => phone.expectCount(`${table} WHERE sync_zone NOT IN ('personal', 'household')`, 0));
        expect(yield* phone.column(entries)).toEqual(before);
        yield* phone.expectCount('transaction_entries WHERE category_id IS NULL', 1);
        yield* phone.expectCount('transactions', 1);
        yield* phone.expectCount('sync_pending', 0);
        yield* phone.expectCount('pragma_foreign_key_check', 0);
        expect(yield* phone.column(MY_ACCOUNTS)).toEqual(mine);
    })
);

it.effect('a CSV file holds only my payments, and importing one replaces only mine', () =>
    Effect.gen(function* () {
        const phone = yield* openCouple;
        const theirs = yield* phone.column(FAMILY_ROWS);
        const theirBalances = yield* phone.column(FAMILY_BALANCES);
        const csv = yield* phone.onServices(
            Effect.flatMap(ExporterService, service => service.exportToCsv()).pipe(Effect.provide(ExporterService.layer))
        );

        expect(theirs).toHaveLength(1);
        expect(csv.trim().split('\n')).toHaveLength(2);
        yield* phone.onServices(
            Effect.flatMap(ImporterService, service => service.replaceAll(IMPORT_PRESETS[ImportPresetEnum.Budgie], NEW_CSV)).pipe(
                Effect.provide(ImporterService.layer)
            )
        );
        expect(yield* phone.column(MY_ACCOUNTS)).toEqual(['Vault']);
        expect(yield* phone.column(FAMILY_ROWS)).toEqual(theirs);
        expect(yield* phone.column(FAMILY_BALANCES)).toEqual(theirBalances);
    })
);
