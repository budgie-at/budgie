import { TransferConsolidationService } from '@budgie/ledger';
import { expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import { openOwnDevices, makeFamilyZone, settleOwnDevices } from '../../harness/cloud/own-devices';

import type { OwnDevice } from '../../harness/cloud/own-devices';

const MY_IBAN = 'UA111';
const THEIR_IBAN = 'UA222';
const MINE = `SELECT json_array(t.type, t.from_account_id IS NOT NULL, t.to_account_id IS NOT NULL, e.category_id, e.amount) AS value
    FROM transactions t INNER JOIN transaction_entries e ON e.transaction_id = t.id WHERE t.sync_zone = 'personal'`;
const SENT = '["TRANSFER",1,0,null,10000000]';
const RECEIVED = '["TRANSFER",0,1,null,10000000]';

const match = (device: OwnDevice) => device.onServices(Effect.flatMap(TransferConsolidationService, service => service.consolidate(null)));

const openCouple = (sentTo: string | null, receivedFrom: string | null) =>
    Effect.gen(function* () {
        const devices = yield* openOwnDevices(['a1', 'b1']);
        const [phone, partner] = devices;
        const family = makeFamilyZone('a');

        yield* phone.seed.accountPair(MY_IBAN);
        yield* partner.seed.accountPair(null, THEIR_IBAN);
        yield* phone.bank('tx-expense');
        yield* partner.bank('tx-income');
        yield* phone.run('UPDATE transaction_entries SET to_iban = ?', sentTo ?? '');
        yield* partner.run('UPDATE transaction_entries SET to_iban = ?', receivedFrom ?? '');
        yield* Effect.forEach(devices, device => device.join(family));

        const [mine] = yield* phone.column<string>(`SELECT sync_id AS value FROM accounts WHERE iban = '${MY_IBAN}'`);
        const [theirs] = yield* partner.column<string>(`SELECT sync_id AS value FROM accounts WHERE iban = '${THEIR_IBAN}'`);

        return { phone, partner, mine, theirs, settle: settleOwnDevices(devices) };
    });

it.effect.each([
    { name: 'both banks name the other account', sentTo: THEIR_IBAN, receivedFrom: MY_IBAN },
    { name: 'only the bank of the payer does', sentTo: THEIR_IBAN, receivedFrom: null },
    { name: 'only the bank of the receiver does', sentTo: null, receivedFrom: MY_IBAN }
])('a payment inside the family is a transfer for both when $name', ({ sentTo, receivedFrom }) =>
    Effect.gen(function* () {
        const { phone, partner, mine, theirs, settle } = yield* openCouple(sentTo, receivedFrom);

        yield* match(phone);
        expect(yield* phone.column(MINE)).toEqual(['["EXPENSE",1,0,null,10000000]']);
        yield* phone.share(mine);
        yield* partner.share(theirs);
        yield* settle;
        yield* match(phone);
        yield* settle;
        yield* match(partner);
        yield* settle;
        expect(yield* phone.column(MINE)).toEqual([SENT]);
        expect(yield* partner.column(MINE)).toEqual([RECEIVED]);
        yield* partner.expectCount(`transactions WHERE sync_zone = 'a' AND type = 'TRANSFER'`, 1);
        yield* phone.share(mine, false);
        yield* partner.share(theirs, false);
        yield* settle;
        yield* match(phone);
        expect(yield* phone.column(MINE)).toEqual([SENT]);
    })
);

it.effect('a payment inside the family stays an expense when I gave it a category', () =>
    Effect.gen(function* () {
        const { phone, partner, theirs, settle } = yield* openCouple(THEIR_IBAN, null);

        yield* phone.run(`UPDATE transaction_entries SET category_id = 1, category_source = 'USER'`);
        yield* partner.share(theirs);
        yield* settle;
        yield* match(phone);
        expect(yield* phone.column(MINE)).toEqual(['["EXPENSE",1,0,1,10000000]']);
    })
);
