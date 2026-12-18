import { describe, expect, it, vi } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Schema from 'effect/Schema';

import { buildInzhurOperationsWorkbook } from '../../harness/inzhur/build-inzhur-operations-workbook';
import { fetchInzhurOperationsLedger } from '../../harness/inzhur/fetch-inzhur-operations-ledger';
import { importInzhurOperations } from '../../harness/inzhur/import-inzhur-operations';
import { TOP_UP_TYPE } from '../../harness/inzhur/inzhur-operation-rows.constant';
import { makeInzhurOperationsLayer } from '../../harness/inzhur/make-inzhur-operations-layer';
import { requireInzhurSetup } from '../../harness/inzhur/require-inzhur-setup';

const URI = 'hermes-time-zone.xlsx';

const layer = makeInzhurOperationsLayer({
    [URI]: buildInzhurOperationsWorkbook([
        { at: '2026-01-10T10:00:00', type: TOP_UP_TYPE, debit: 1000 },
        { at: '2026-07-10T10:00:00', type: TOP_UP_TYPE, debit: 500 }
    ])
});

const FormatPartsSchema = Schema.Array(
    Schema.Struct({
        type: Schema.Literals([
            'day',
            'dayPeriod',
            'era',
            'fractionalSecond',
            'hour',
            'literal',
            'minute',
            'month',
            'second',
            'timeZoneName',
            'weekday',
            'year'
        ]),
        value: Schema.String
    })
);

const hermesFormatToParts = Effect.acquireRelease(
    Effect.sync(() => {
        const original = Reflect.get(Intl.DateTimeFormat.prototype, 'formatToParts');

        return vi.spyOn(Intl.DateTimeFormat.prototype, 'formatToParts').mockImplementation(function formatToPartsWithHermesTimeZoneName(
            this: Intl.DateTimeFormat,
            date
        ) {
            const parts = Schema.decodeUnknownSync(FormatPartsSchema)(Reflect.apply(original, this, [date]));

            return parts.map(part => (part.type === 'timeZoneName' ? { ...part, value: 'GMT' } : part));
        });
    }),
    spy =>
        Effect.sync(() => {
            spy.mockRestore();
        })
);

describe('inzhur/hermes-time-zone', () => {
    it.effect('stores Kyiv wall-clock operations at their real instant when formatToParts reports longOffset as GMT', () =>
        Effect.gen(function* () {
            yield* hermesFormatToParts;

            const kyivOffsetPart = new Intl.DateTimeFormat('en-US', { timeZone: 'Europe/Kyiv', timeZoneName: 'longOffset' })
                .formatToParts(Date.parse('2026-07-10T07:00:00Z'))
                .find(part => part.type === 'timeZoneName');

            expect(kyivOffsetPart?.value).toBe('GMT');

            const summary = yield* importInzhurOperations(URI);
            const { cashSync } = yield* requireInzhurSetup();
            const times = (yield* fetchInzhurOperationsLedger).map(({ operatedAt }) => operatedAt.toISOString()).sort();

            expect(times).toEqual(['2026-01-10T08:00:00.000Z', '2026-07-10T07:00:00.000Z']);
            expect(summary.periodFrom).toBe('2026-01-10');
            expect(cashSync.backwardSyncedAt).toEqual(new Date('2026-01-10T08:00:00.000Z'));
        }).pipe(Effect.scoped, Effect.provide(layer))
    );
});
