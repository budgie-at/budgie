import { makeTestDbLayer, TestSeedService } from '@budgie-at/test-kit';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import { testDb } from '../../harness';
import { startWith } from '../../harness/cloud/merge-devices';

const TITLES = ['Trip', 'Food', 'Work'];
const PRIMARY = `SELECT g.title AS value FROM transaction_tags x INNER JOIN tags g ON g.id = x.tag_id WHERE x.is_primary = 1`;
const start = startWith(device => [
    device.bank('tx-expense'),
    Effect.forEach(TITLES, title => new TestSeedService(testDb).tag(title)),
    device.run(
        `INSERT INTO transaction_tags (sync_id, transaction_id, tag_id, is_primary)
        SELECT 'link-' || g.title, t.id, g.id, g.title = 'Trip' FROM transactions t, tags g WHERE g.title IN ('Trip', 'Food', 'Work')`
    )
]);
const makePrimary = (title: string) =>
    [`UPDATE transaction_tags SET is_primary = 0`, `UPDATE transaction_tags SET is_primary = 1 WHERE sync_id = 'link-${title}'`] as const;

describe('cloud-sync/the main tag of a transaction', () => {
    it.layer(makeTestDbLayer(null), { excludeTestServices: true })('two devices', it => {
        it.effect('moves to another tag and back', () =>
            Effect.gen(function* () {
                const { phone, both, exchange, exchanged } = yield* start;

                yield* exchange;

                for (const title of TITLES.toReversed()) {
                    yield* Effect.forEach(makePrimary(title), sql => phone.run(sql));
                    yield* exchanged();
                    yield* both(device => Effect.map(device.column(PRIMARY), values => void expect(values).toEqual([title])));
                }
            })
        );

        it.effect('moves to another tag when the old one is removed', () =>
            Effect.gen(function* () {
                const { phone, both, exchange, exchanged } = yield* start;

                yield* exchange;
                yield* phone.run(`DELETE FROM transaction_tags WHERE sync_id = 'link-Trip'`);
                yield* Effect.forEach(makePrimary('Food'), sql => phone.run(sql));
                yield* exchanged();
                yield* both(device => Effect.map(device.column(PRIMARY), values => void expect(values).toEqual(['Food'])));
            })
        );

        it.effect.each([
            { name: 'keeps the old one', tabletPrimary: 'Trip' },
            { name: 'keeps its own choice', tabletPrimary: 'Work' }
        ])('the other device removed the new one offline and $name', ({ tabletPrimary }) =>
            Effect.gen(function* () {
                const { phone, tablet, both, exchange, exchanged } = yield* start;

                yield* exchange;
                yield* Effect.forEach(makePrimary('Food'), sql => phone.run(sql));
                yield* tablet.run(`DELETE FROM transaction_tags WHERE sync_id = 'link-Food'`);
                yield* Effect.forEach(makePrimary(tabletPrimary), sql => tablet.run(sql));
                yield* exchanged();
                yield* both(device => Effect.map(device.column(PRIMARY), values => void expect(values).toEqual([tabletPrimary])));
            })
        );

        it.effect('goes back to the old one when the other device removed the new one', () =>
            Effect.gen(function* () {
                const { phone, tablet, both, exchange, exchanged } = yield* start;

                yield* exchange;
                yield* phone.run(`DELETE FROM transaction_tags WHERE sync_id = 'link-Food'`);
                yield* Effect.forEach(makePrimary('Food'), sql => tablet.run(sql));
                yield* phone.push;
                yield* tablet.pull();
                yield* exchanged();
                yield* both(device => Effect.map(device.column(PRIMARY), values => void expect(values).toEqual(['Trip'])));
            })
        );

        it.effect('stays on a remaining tag when both devices removed one', () =>
            Effect.gen(function* () {
                const { phone, tablet, both, exchange, exchanged } = yield* start;

                yield* exchange;
                yield* phone.run(`DELETE FROM transaction_tags WHERE sync_id = 'link-Trip'`);
                yield* Effect.forEach(makePrimary('Food'), sql => phone.run(sql));
                yield* tablet.run(`DELETE FROM transaction_tags WHERE sync_id = 'link-Food'`);
                yield* phone.push;
                yield* tablet.pull();
                yield* exchanged();
                yield* both(device => Effect.map(device.column(PRIMARY), values => void expect(values).toEqual(['Work'])));
            })
        );
    });
});
