import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import { parseCsvOverview } from '../src/import/utils/csv-parser.util';

describe('parseCsvOverview', () => {
    it.effect('keeps headers of files without data rows and renames duplicates', () =>
        Effect.gen(function* () {
            expect(yield* parseCsvOverview('id,id\n\n')).toEqual({ headers: ['id', 'id_1'], rowCount: 0, samples: { id: [], id_1: [] } });
            expect(yield* parseCsvOverview('')).toEqual({ headers: [], rowCount: 0, samples: {} });
        })
    );

    it.effect.each([',', '\t', '|', ';', '\u001E', '\u001F'])('detects the %j delimiter around quoted multiline fields', delimiter =>
        Effect.gen(function* () {
            const overview = yield* parseCsvOverview(
                [`note${delimiter}amount`, `"Store${delimiter}\r\n""Market"""${delimiter}1`, `Shop${delimiter}2`].join('\r\n')
            );

            expect(overview).toEqual({
                headers: ['note', 'amount'],
                rowCount: 2,
                samples: { note: [`Store${delimiter}\r\n"Market"`, 'Shop'], amount: ['1', '2'] }
            });
        })
    );

    it.effect('guesses the delimiter from the whole file when an early quoted field is longer than 1 MiB', () =>
        Effect.gen(function* () {
            const overview = yield* parseCsvOverview(
                `date,year;note,comment;amount\r\n"start\r\n${'x'.repeat(1_100_000)};end""ok"" Safe";14\r\n${'2025;test;12\r\n'.repeat(15)}`
            );

            expect(overview.headers).toEqual(['date,year', 'note,comment', 'amount']);
            expect(overview.rowCount).toBe(16);
        })
    );
});
