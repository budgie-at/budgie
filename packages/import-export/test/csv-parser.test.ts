import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import Papa from 'papaparse';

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

    it.effect.each([49, 50, 51])('keeps the first 50 non-empty samples per column of %i sparse values and counts every row', valueCount =>
        Effect.gen(function* () {
            const values = Array.from({ length: valueCount }, (_, index) => `value ${index}`);
            const overview = yield* parseCsvOverview(
                [
                    'id,note',
                    ...values.flatMap((value, index) => [`${index}, ${value} `, `,  `]),
                    ...Array.from({ length: 60 }, () => ',late')
                ].join('\n')
            );

            expect(overview.rowCount).toBe(valueCount * 2 + 60);
            expect(overview.samples['id']).toEqual(values.slice(0, 50).map((_, index) => String(index)));
            expect(overview.samples['note']).toEqual([...values, ...Array.from({ length: 60 }, () => 'late')].slice(0, 50));
        })
    );

    it.effect.each([
        ['short and long rows', 'date,amount,note\n1\n2,3,4,5,6\n7,8,9'],
        ['blank lines around the header and rows', '\n\r\ndate,amount\n\n1,2\n\n\n3,4\n\n'],
        ['a byte order mark', '\uFEFFдата;сума\n2026-01-02;12,50\n'],
        ['non-Latin text and emoji', 'Опис,金額\n"Кава\nі 🥐",１２\nßtraße,€3'],
        ['an unterminated quote', 'date,note\n1,"open\n2,three']
    ])('matches a full parse for %s', ([, csvText]) =>
        Effect.gen(function* () {
            const { data, meta } = Papa.parse<Partial<Record<string, string>>>(csvText, { header: true, skipEmptyLines: true });
            const headers = meta.fields ?? [];

            expect(yield* parseCsvOverview(csvText)).toEqual({
                headers,
                rowCount: data.length,
                samples: Object.fromEntries(
                    headers.map(header => [header, data.map(row => row[header]?.trim() ?? '').filter(value => value !== '')])
                )
            });
        })
    );
});
