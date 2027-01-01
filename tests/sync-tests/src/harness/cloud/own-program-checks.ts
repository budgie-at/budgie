import * as Effect from 'effect/Effect';

import { isDefined, isEmptyArray, isNotEmptyArray } from '@rnw-community/shared';

import { FAMILY_ITEMS, OWN_ITEMS } from './own-items';
import { checkStoredBalances, settleOwnProgram } from './own-program-state';
import { queryRows } from './share-harness';

import type { OwnDevice } from './own-devices';
import type { OwnProgramInterface } from './own-program-state';

interface BalanceInterface {
    readonly syncId: string;
    readonly amount: number;
}

export const LIVE = `SELECT json_array(t.sync_id, t.type, t.title, t.comment, p.sync_id, t.consolidation_type, f.sync_id, o.sync_id, t.exchange_rate, t.updated_by,
        t.external_id, t.operated_at) AS value
    FROM transactions t LEFT JOIN transactions p ON p.id = t.consolidation_parent_transaction_id LEFT JOIN accounts f ON f.id = t.from_account_id
    LEFT JOIN accounts o ON o.id = t.to_account_id WHERE t.sync_zone = 'personal' AND t.deleted_at IS NULL
    UNION ALL
    SELECT json_array(e.sync_id, t.sync_id, o.sync_id, a.sync_id, e.amount, e.type, e.kind, c.sync_id, e.category_source, e.sequence, e.deleted_at IS NOT NULL)
    FROM transaction_entries e INNER JOIN transactions t ON t.id = e.transaction_id LEFT JOIN transactions o ON o.id = e.original_transaction_id
    LEFT JOIN accounts a ON a.id = e.account_id LEFT JOIN categories c ON c.id = e.category_id
    WHERE t.sync_zone = 'personal' AND t.deleted_at IS NULL
    UNION ALL
    SELECT json_array(t.sync_id, r.fingerprint) FROM transaction_receipts r INNER JOIN transactions t ON t.id = r.transaction_id
    WHERE t.sync_zone = 'personal' AND t.deleted_at IS NULL
    UNION ALL
    SELECT json_array(a.sync_id, x.external_id) FROM account_external_ids x INNER JOIN accounts a ON a.id = x.account_id
    WHERE a.sync_zone = 'personal' AND a.deleted_at IS NULL
    UNION ALL
    SELECT json_array(sync_id, title, type, is_active, title_search) FROM accounts WHERE sync_zone = 'personal' AND deleted_at IS NULL
    ORDER BY 1`;

const BALANCES = `SELECT a.sync_id AS syncId, COALESCE(b.amount, 0) AS amount FROM accounts a LEFT JOIN account_balances b ON b.account_id = a.id
    WHERE a.sync_zone = ? AND a.deleted_at IS NULL ORDER BY 1`;

const LEAVES = `SELECT a.sync_id AS syncId, COALESCE(SUM(CASE e.type WHEN 'DEBIT' THEN e.amount ELSE -e.amount END), 0) AS amount
    FROM accounts a LEFT JOIN transaction_entries e ON e.account_id = a.id AND e.deleted_at IS NULL
        AND EXISTS (SELECT 1 FROM transactions t WHERE t.id = COALESCE(e.original_transaction_id, e.transaction_id) AND t.deleted_at IS NULL
            AND (t.consolidation_type IS NULL OR t.external_id IS NOT NULL))
    WHERE a.sync_zone = 'personal' AND a.deleted_at IS NULL GROUP BY a.id ORDER BY 1`;

const PAYMENTS = `SELECT t.external_id AS name, a.sync_id AS account, COALESCE(t.deleted_at, p.deleted_at, e.deleted_at) IS NOT NULL AS isHidden
    FROM transactions t LEFT JOIN transactions p ON p.id = t.consolidation_parent_transaction_id
    INNER JOIN transaction_entries e ON COALESCE(e.original_transaction_id, e.transaction_id) = t.id INNER JOIN accounts a ON a.id = e.account_id
    WHERE t.sync_zone = 'personal' AND t.external_id IS NOT NULL`;

const listSyncIds = (rows: readonly BalanceInterface[]) => JSON.stringify(rows.map(({ syncId }) => syncId));

const isSame = (left: unknown, right: unknown) => JSON.stringify(left) === JSON.stringify(right);

const readLive = (device: OwnDevice) =>
    Effect.map(queryRows<{ readonly value: string }>(device.database, LIVE), rows => rows.map(({ value }) => value));

const checkUploadsEnd = Effect.fnUntraced(function* (program: OwnProgramInterface) {
    const { family, zones } = program;
    const all = [...zones.values(), ...(isDefined(family) ? [family] : [])];

    if ((yield* settleOwnProgram(program)) > 10) {
        program.flag('uploads never end while iCloud is full');
    }

    for (const zone of all) {
        zone.isFull = false;
    }

    if ((yield* settleOwnProgram(program)) > 10) {
        program.flag('uploads never end');
    }
});

const checkSamePhones = Effect.fnUntraced(function* (program: OwnProgramInterface, first: OwnDevice, others: readonly OwnDevice[]) {
    const mine = yield* readLive(first);

    for (const other of others) {
        const theirs = yield* readLive(other);

        const items = yield* other.column<string>(OWN_ITEMS);
        const myItems = yield* first.column<string>(OWN_ITEMS);

        if (!isSame(myItems, items)) {
            program.flag(
                'items of a person differ',
                first.name,
                myItems.filter(row => !items.includes(row)),
                other.name,
                items.filter(row => !myItems.includes(row))
            );
        }

        if (mine.join('\n') !== theirs.join('\n')) {
            program.flag(
                'phones of a person differ',
                first.name,
                mine.filter(row => !theirs.includes(row)),
                other.name,
                theirs.filter(row => !mine.includes(row))
            );
        }
    }
});

const checkNotes = Effect.fnUntraced(function* (program: OwnProgramInterface, first: OwnDevice) {
    for (const { syncId, comment } of yield* queryRows<{ readonly syncId: string; readonly comment: string | null }>(
        first.database,
        `SELECT sync_id AS syncId, comment FROM transactions WHERE sync_zone = 'personal' AND deleted_at IS NULL`
    )) {
        if (program.notes.get(syncId)?.includes(comment ?? '') === false) {
            program.flag('a note is lost', first.name, syncId, comment, program.notes.get(syncId));
        }
    }
});

const checkPayments = Effect.fnUntraced(function* (program: OwnProgramInterface, { person, database }: OwnDevice, live: readonly string[]) {
    const lines = yield* queryRows<{ readonly name: string; readonly account: string; readonly isHidden: number }>(database, PAYMENTS);
    const endsLive = (account: string, path: readonly string[] = []): boolean => {
        const next = program.replaced.get(account);

        return live.includes(account) || (isDefined(next) && !path.includes(next) && endsLive(next, [...path, account]));
    };
    const isLost = ({ account, isHidden }: (typeof lines)[number]) => (live.includes(account) ? isHidden === 1 : endsLive(account));

    for (const [name, isKept] of [...program.payments].filter(([each]) => each.includes(`-${person}-`))) {
        const own = lines.filter(line => line.name === name);

        if (isKept ? own.some(isLost) || (isEmptyArray(own) && !program.dirty.has(person)) : own.some(line => line.isHidden === 0)) {
            program.flag(isKept ? 'a payment is lost' : 'a deleted payment came back', name, own);
        }
    }
});

const checkFamilyView = Effect.fnUntraced(function* (
    program: OwnProgramInterface,
    first: OwnDevice,
    balances: readonly BalanceInterface[]
) {
    const { person } = first;
    const member = first.getFamily()?.records.get(`${person}/member`)?.record.copy.member;
    const sharing = first.zone.records.get('sharing')?.record.doc ?? {};
    const open = balances.filter(({ syncId }) => isDefined(member) && sharing[syncId]?.[0]['member'] === member);

    for (const reader of program.devices.filter(device => device.person !== person)) {
        const seen = yield* queryRows(reader.database, BALANCES, [person]);
        const isTogether = isDefined(reader.getFamily()) && reader.getFamily() === first.getFamily();

        if (!isSame(seen, isTogether ? open : [])) {
            program.flag('the family sees something else', person, 'on', reader.name, seen, open);
        }

        if (isTogether) {
            const names = listSyncIds(open);
            const items = yield* queryRows(reader.database, FAMILY_ITEMS, [person, names]);
            const expected = yield* queryRows(first.database, FAMILY_ITEMS, ['personal', names]);

            if (!isSame(items, expected)) {
                program.flag('the family sees other items', person, 'on', reader.name, items, expected);
            }
        }
    }
});

const checkPerson = Effect.fnUntraced(function* (program: OwnProgramInterface, person: string) {
    const [first, ...others] = program.devices.filter(device => device.person === person);

    yield* checkSamePhones(program, first, others);
    yield* checkNotes(program, first);

    const balances = yield* queryRows<BalanceInterface>(first.database, BALANCES, ['personal']);
    const leaves = yield* queryRows(first.database, LEAVES);
    const live = balances.map(({ syncId }) => syncId);

    yield* checkPayments(program, first, live);

    if (!program.dirty.has(person) && !isSame(balances, leaves)) {
        program.flag('money appeared or disappeared', balances, leaves);
    }

    yield* checkFamilyView(program, first, balances);
});

const checkOldMemberships = (program: OwnProgramInterface) => {
    const { family } = program;

    for (const { record } of family?.records.values() ?? []) {
        const { value, member } = record.copy;
        const [person] = record.name.split('/');

        if (isDefined(value) && member !== family?.records.get(`${person}/member`)?.record.copy.member) {
            program.flag('copies of an old membership stay', record.name);
        }
    }
};

const checkNothingWaits = Effect.fnUntraced(function* (program: OwnProgramInterface, device: OwnDevice) {
    const waiting = yield* queryRows(
        device.database,
        `SELECT 'row' AS place, record_type AS type, sync_id AS name, payload AS more FROM sync_pending
        UNION ALL SELECT 'doc', record_type, sync_id, payload FROM sync_record WHERE sync_zone = 'WAITING'
        UNION ALL SELECT 'mark', sync_zone || record_type, sync_id, operation || changed_columns FROM sync_outbox WHERE sync_zone IN ('personal', 'FAMILY')`
    );

    if (isNotEmptyArray(waiting)) {
        program.flag('something waits for ever', device.name, waiting);
    }
});

export const checkOwnProgram = Effect.fnUntraced(function* (program: OwnProgramInterface) {
    yield* checkUploadsEnd(program);

    for (const person of ['a', 'b', 'c']) {
        yield* checkPerson(program, person);
    }

    checkOldMemberships(program);

    for (const device of program.devices) {
        yield* checkNothingWaits(program, device);
        yield* checkStoredBalances(program, device);
    }
});
