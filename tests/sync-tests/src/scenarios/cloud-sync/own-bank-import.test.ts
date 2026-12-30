import { expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import { openOwnFamily } from '../../harness/cloud/own-devices';

import type { OwnDevice } from '../../harness/cloud/own-devices';

const PAYMENT = `SELECT json_array(t.type, t.comment, t.deleted_at IS NOT NULL, t.to_account_id IS NOT NULL, e.category_id, e.category_source, e.amount) AS value
    FROM transactions t INNER JOIN transaction_entries e ON e.transaction_id = t.id WHERE t.external_id = 'both' ORDER BY e.id`;
const LINES = `transaction_entries WHERE transaction_id = (SELECT id FROM transactions WHERE external_id = 'both')`;

const EDITS: Readonly<Record<string, (device: OwnDevice) => Effect.Effect<unknown, unknown>>> = {
    'a note': device => device.edit(`UPDATE transactions SET comment = 'Lunch', updated_by = 'user' WHERE external_id = 'both'`),
    'a category': device =>
        device.edit(`UPDATE transaction_entries SET category_id = 3, category_source = 'USER' WHERE id IN (SELECT id FROM ${LINES})`),
    'a suggested category': device =>
        device.edit(`UPDATE transaction_entries SET category_id = 3, category_source = 'AI' WHERE id IN (SELECT id FROM ${LINES})`),
    'the other account': device => device.convertExpense('both'),
    'a deletion': device => device.edit(`UPDATE transactions SET deleted_at = 5, updated_by = 'user' WHERE external_id = 'both'`)
};

const importPayment = (device: OwnDevice) =>
    Effect.andThen(
        device.bank('both', { seconds: 60 }),
        device.run(`UPDATE transactions SET sync_id = 'id-from-the-bank' WHERE external_id = 'both'`)
    );

it.effect.each(Object.entries(EDITS))('%s given on one phone holds when the other one imports the same bank payment later', ([, change]) =>
    Effect.gen(function* () {
        const { phone, tablet, settle } = yield* openOwnFamily;

        yield* importPayment(phone);
        yield* change(phone);

        const expected = yield* phone.column(PAYMENT);

        yield* phone.publish();
        yield* importPayment(tablet);
        yield* settle;
        yield* tablet.expectCount(`transactions WHERE external_id = 'both'`, 1);
        expect(yield* phone.column(PAYMENT)).toEqual(expected);
        expect(yield* tablet.column(PAYMENT)).toEqual(expected);
    })
);
